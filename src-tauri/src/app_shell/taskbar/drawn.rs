//! The icon beside the clock, the window Moru stands in and the panel, drawn from what `outings` and `told`
//! say, and every press in them.

use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant, SystemTime};

use atlas_contract::Moment;
use futures_util::StreamExt as _;
use futures_util::stream::{self, BoxStream};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::webview::PageLoadEvent;
use tauri::{
    AppHandle, Manager, PhysicalPosition, PhysicalSize, Url, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};
use tokio::sync::mpsc;
use tokio::time::{sleep, timeout_at};

use super::outings::{Face, Outings, Surroundings, Wants};
use super::page::{PANEL_LABEL, Press, SCHEME};
use super::places::{Area, Room, Screen};
use super::tasks::Tasks;
use super::told::{OfMoru, OfPanel, spoken};
use crate::MAIN_WINDOW_LABEL;
use crate::app_shell::asks_of_tasks::{Task, TasksNow};
use crate::app_shell::closed_window::{comes_out, language};
use crate::app_shell::deep_link::keep_task;
use crate::app_shell::outside_window::said::Said;
use crate::app_shell::outside_window::sessions::OfTask;
use crate::app_shell::outside_window::words::Language;
use crate::app_shell::quit::ask_to_quit;
use crate::app_shell::system_calls::windows::{is_screen_free, stands_in_one_step};
use crate::app_shell::window::show_main_window;

const ICON_ID: &str = "ontology-atlas-taskbar";
const OPENS: &str = "ontology-atlas-taskbar-opens";
const QUITS: &str = "ontology-atlas-taskbar-quits";

/// While he is out or has something to tell: no notice comes of a full screen that begins or ends.
const LOOKS_AGAIN: Duration = Duration::from_secs(1);
/// The panel says how long ago something was.
const PANEL_GOES_ON: Duration = Duration::from_secs(20);
/// He comes to himself and climbs back behind the taskbar (`page/moru.js`).
const LEAVES: Duration = Duration::from_millis(1_300);
/// The card or the panel fades out (`--goes` in `page/shared.css`), before its window changes.
const FADES: Duration = Duration::from_millis(160);
/// A press on the icon takes the focus off the panel first, which closes it, and then asks for it.
const SAME_PRESS: Duration = Duration::from_millis(300);
/// More presses at once are none of a person.
const PRESSES_AT_ONCE: usize = 32;

enum Heard {
    Tasks(TasksNow),
    Pressed(Press),
    IconPressed,
}

/// Once, as the app starts.
#[expect(
    dead_code,
    reason = "`lib.rs` starts it once the work that changes that file is in `main`"
)]
pub(crate) fn watch_from_now_on(
    app: &AppHandle,
    follow: fn(&AppHandle) -> BoxStream<'static, TasksNow>,
    named: fn(&AppHandle, &str) -> Option<Task>,
) -> tauri::Result<()> {
    let serves = tauri::plugin::Builder::<tauri::Wry>::new("taskbar-pages")
        .register_uri_scheme_protocol(SCHEME, |_, request| {
            super::page::answer(request.uri().path())
        })
        .build();
    app.plugin(serves)?;
    let (tells, queue) = mpsc::channel(PRESSES_AT_ONCE);
    let taskbar = Taskbar::new(app, tells)?;
    tauri::async_runtime::spawn(taskbar.goes_on(follow(app), queue, named));
    Ok(())
}

struct Taskbar {
    app: AppHandle,
    icon: TrayIcon,
    tells: mpsc::Sender<Heard>,
    /// As the icon shows it now.
    drawn: Option<(Face, String, Language)>,
    moru: Option<MoruWindow>,
    panel: Option<PanelWindow>,
    panel_closed_at: Option<Instant>,
    is_pointed_at: bool,
}

struct MoruWindow {
    page: Page,
    number: u64,
    room: Room,
}

struct PanelWindow {
    page: Page,
    high: f64,
}

/// A window with one of the pages. What it is told before it has loaded is told once it has.
struct Page {
    window: WebviewWindow,
    told: Arc<Mutex<Told>>,
}

#[derive(Default)]
struct Told {
    now: String,
    has_loaded: bool,
}

impl Taskbar {
    fn new(app: &AppHandle, tells: mpsc::Sender<Heard>) -> tauri::Result<Self> {
        let presses = tells.clone();
        let icon = TrayIconBuilder::with_id(ICON_ID)
            .icon(picture(Face::Quiet, 1.0))
            .show_menu_on_left_click(false)
            .on_tray_icon_event(move |_, event| {
                if let TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                } = event
                {
                    hears(&presses, Heard::IconPressed);
                }
            })
            .on_menu_event(|app, event| match event.id().0.as_str() {
                OPENS => show_main_window(app),
                QUITS => ask_to_quit(app),
                _ => {}
            })
            .build(app)?;
        Ok(Self {
            app: app.clone(),
            icon,
            tells,
            drawn: None,
            moru: None,
            panel: None,
            panel_closed_at: None,
            is_pointed_at: false,
        })
    }

    async fn goes_on(
        mut self,
        tasks: BoxStream<'static, TasksNow>,
        queue: mpsc::Receiver<Heard>,
        named: fn(&AppHandle, &str) -> Option<Task>,
    ) {
        let pressed = stream::unfold(queue, async |mut queue| Some((queue.recv().await?, queue)));
        let mut heard = std::pin::pin!(stream::select(tasks.map(Heard::Tasks), pressed));
        let mut rows = Tasks::default();
        let mut outings = Outings::new(rows.shown(&TasksNow::default(), |_| None, now()));
        loop {
            self.shows(&mut outings);
            let next = heard.next();
            let next = match self.looks_again_at(&outings) {
                None => next.await.map(Some),
                Some(at) => timeout_at(at.into(), next)
                    .await
                    .map_or(Some(None), |heard| heard.map(Some)),
            };
            match next {
                None => return,
                Some(None) => {}
                Some(Some(Heard::Tasks(tasks))) => {
                    let app = self.app.clone();
                    let named = |id: &str| named(&app, id).map(Arc::new);
                    let shown = rows.shown(&tasks, named, now());
                    outings.hears(tasks.agents, shown, self.wants(), Instant::now());
                }
                Some(Some(Heard::Pressed(press))) => self.takes(press, &mut outings),
                Some(Some(Heard::IconPressed)) => self.toggles_the_panel(&mut outings),
            }
        }
    }

    fn looks_again_at(&self, outings: &Outings) -> Option<Instant> {
        let now = Instant::now();
        let busy = outings.is_busy().then(|| now + LOOKS_AGAIN);
        let panel = self.panel.as_ref().map(|_| now + PANEL_GOES_ON);
        let due = outings.due_at().map(|at| at.max(now));
        let narrows = self.moru.as_ref().and_then(|moru| moru.room.narrows_at());
        [busy, panel, due, narrows].into_iter().flatten().min()
    }

    fn wants(&self) -> Wants {
        let comes = comes_out(&self.app);
        Wants {
            for_waits: comes.for_waits,
            for_failures: comes.for_failures,
            after_work: comes.after_work(),
        }
    }

    fn language(&self) -> Language {
        language(&self.app).unwrap_or(Language::English)
    }

    fn takes(&mut self, press: Press, outings: &mut Outings) {
        match press {
            Press::PointsAt(is_over) => self.is_pointed_at = is_over,
            Press::Leave => {
                outings.is_sent_back();
            }
            Press::Open => self.opens(outings.is_sent_back()),
            Press::Task(terminal) => {
                let shown = outings.shown();
                let rows = [&shown.waits, &shown.others, &shown.works, &shown.idle];
                let pressed = rows.into_iter().flatten().find(|one| one.agent == terminal);
                self.opens(pressed.and_then(|one| one.task.clone()));
            }
            Press::Atlas => self.opens(None),
            Press::Quit => {
                self.closes_the_panel();
                ask_to_quit(&self.app);
            }
            Press::Close => self.closes_the_panel(),
        }
    }

    fn opens(&mut self, task: Option<OfTask>) {
        self.closes_the_panel();
        show_main_window(&self.app);
        if let Some(task) = task
            && let Err(error) = keep_task(&self.app, &task.id, &task.repository)
        {
            log::warn!("taskbar: the task was not opened: {error}");
        }
    }

    fn shows(&mut self, outings: &mut Outings) {
        let around = Surroundings {
            is_person_looking: self.is_atlas_in_front() || self.panel.is_some(),
            is_in_sight: is_screen_free(),
            is_pointed_at: self.is_pointed_at,
        };
        outings.goes_on(Instant::now(), around, self.wants());
        self.draws_the_icon(outings);
        if let Err(error) = self.draws_moru(outings, around.is_in_sight) {
            log::warn!("taskbar: Moru did not come out: {error}");
        }
        if let Err(error) = self.draws_the_panel(outings) {
            log::warn!("taskbar: the panel was not drawn: {error}");
        }
    }

    fn is_atlas_in_front(&self) -> bool {
        let window = self.app.get_webview_window(MAIN_WINDOW_LABEL);
        window.is_some_and(|it| it.is_focused().unwrap_or(false))
    }

    fn draws_the_icon(&mut self, outings: &Outings) {
        let (face, language) = (outings.face(), self.language());
        let now = (face, spoken(face, outings.shown(), language), language);
        if self.drawn.as_ref() == Some(&now) {
            return;
        }
        let scale = self.screen().map_or(1.0, |screen| screen.scale);
        let drawn = self
            .icon
            .set_icon(Some(picture(face, scale)))
            .and_then(|()| self.icon.set_tooltip(Some(&now.1)))
            .and_then(|()| self.icon.set_menu(Some(menu(&self.app, language)?)));
        match drawn {
            Ok(()) => self.drawn = Some(now),
            Err(error) => log::warn!("taskbar: the icon was not drawn: {error}"),
        }
    }

    fn draws_moru(&mut self, outings: &Outings, is_in_sight: bool) -> tauri::Result<()> {
        let out = outings.out().filter(|_| is_in_sight);
        let number = out.map(|out| out.number);
        if let Some(moru) = self.moru.take_if(|moru| number != Some(moru.number)) {
            self.is_pointed_at = false;
            moru.page
                .leaves(if is_in_sight { LEAVES } else { Duration::ZERO });
        }
        let Some(out) = out else {
            return Ok(());
        };
        let says = OfMoru::of(out, self.language());
        let Some(screen) = self.screen() else {
            return Ok(());
        };
        let place = screen.of_moru(out.has_card);
        if let Some(moru) = &mut self.moru {
            if moru.room.changes(out.has_card, Instant::now(), FADES) {
                moru.page.stands_at(place)?;
            }
            moru.page.is_told(&says);
        } else {
            let label = format!("taskbar-moru-{}", out.number);
            let page = self.page(&label, "moru.html", place)?;
            page.is_told(&says);
            self.moru = Some(MoruWindow {
                page,
                number: out.number,
                room: Room::new(out.has_card),
            });
        }
        Ok(())
    }

    /// As high as its list, which grows and shrinks while it stands open.
    fn draws_the_panel(&mut self, outings: &Outings) -> tauri::Result<()> {
        let says = OfPanel::of(outings.shown(), now(), self.language());
        let (high, screen) = (says.high(), self.screen());
        let Some(panel) = &mut self.panel else {
            return Ok(());
        };
        panel.page.is_told(&says);
        if let Some(screen) = screen.filter(|_| panel.high.total_cmp(&high).is_ne()) {
            panel.high = high;
            panel.page.stands_at(screen.of_the_panel(high))?;
        }
        Ok(())
    }

    /// The panel says all that he came for, so he goes as it opens.
    fn toggles_the_panel(&mut self, outings: &mut Outings) {
        let just_closed = self
            .panel_closed_at
            .is_some_and(|at| at.elapsed() < SAME_PRESS);
        if self.panel.is_some() || just_closed {
            self.closes_the_panel();
            return;
        }
        outings.is_sent_back();
        outings.is_seen();
        let says = OfPanel::of(outings.shown(), now(), self.language());
        let Some(screen) = self.screen() else {
            return;
        };
        let high = says.high();
        match self.page(PANEL_LABEL, "panel.html", screen.of_the_panel(high)) {
            Ok(page) => {
                page.is_told(&says);
                self.panel = Some(PanelWindow { page, high });
            }
            Err(error) => log::warn!("taskbar: the panel did not open: {error}"),
        }
    }

    fn closes_the_panel(&mut self) {
        if let Some(panel) = self.panel.take() {
            self.panel_closed_at = Some(Instant::now());
            panel.page.leaves(FADES);
        }
    }

    /// Not seen before it has loaded.
    fn page(&self, label: &str, file: &str, place: Area) -> tauri::Result<Page> {
        let url: Url = format!("{SCHEME}://localhost/{file}")
            .parse()
            .map_err(|_| tauri::Error::WindowNotFound)?;
        let takes_keys = label == PANEL_LABEL;
        let told = Arc::new(Mutex::new(Told::default()));
        let (presses, loaded) = (self.tells.clone(), Arc::clone(&told));
        let window = WebviewWindowBuilder::new(&self.app, label, WebviewUrl::CustomProtocol(url))
            .title("Ontology Atlas")
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .resizable(false)
            .skip_taskbar(true)
            .always_on_top(true)
            .visible(false)
            .focused(takes_keys)
            .focusable(takes_keys)
            .on_navigation(move |url| {
                let press = Press::read(url);
                let goes = press.is_none();
                if let Some(press) = press {
                    hears(&presses, Heard::Pressed(press));
                }
                goes
            })
            .on_page_load(move |window, load| {
                if load.event() == PageLoadEvent::Finished {
                    let mut told = loaded.lock().unwrap_or_else(PoisonError::into_inner);
                    told.has_loaded = true;
                    let _ = window.eval(&told.now);
                    let _ = window.show();
                    if takes_keys {
                        let _ = window.set_focus();
                    }
                }
            })
            .build()?;
        if takes_keys {
            let closes = self.tells.clone();
            window.on_window_event(move |event| {
                if matches!(event, WindowEvent::Focused(false)) {
                    hears(&closes, Heard::Pressed(Press::Close));
                }
            });
        }
        let page = Page { window, told };
        page.stands_at(place)?;
        Ok(page)
    }

    fn screen(&self) -> Option<Screen> {
        let monitor = self.app.primary_monitor().ok().flatten()?;
        let work_area = monitor.work_area();
        let icon = self.icon.rect().ok().flatten().map(|icon| {
            let at: PhysicalPosition<f64> = icon.position.to_physical(monitor.scale_factor());
            let size: PhysicalSize<f64> = icon.size.to_physical(monitor.scale_factor());
            Area {
                left: at.x,
                top: at.y,
                wide: size.width,
                high: size.height,
            }
        });
        Some(Screen {
            work_area: Area {
                left: work_area.position.x.into(),
                top: work_area.position.y.into(),
                wide: work_area.size.width.into(),
                high: work_area.size.height.into(),
            },
            scale: monitor.scale_factor(),
            icon,
        })
    }
}

impl Page {
    fn is_told(&self, now: &impl serde::Serialize) {
        let Ok(now) = serde_json::to_string(now) else {
            return;
        };
        let now = format!("window.told={now};window.takes?.(window.told)");
        let mut told = self.told.lock().unwrap_or_else(PoisonError::into_inner);
        if told.now == now {
            return;
        }
        if told.has_loaded {
            let _ = self.window.eval(&now);
        }
        told.now = now;
    }

    #[expect(
        clippy::cast_possible_truncation,
        reason = "rounded places on a screen"
    )]
    fn stands_at(&self, place: Area) -> tauri::Result<()> {
        let at = (place.left as i32, place.top as i32);
        let size = (place.wide as i32, place.high as i32);
        stands_in_one_step(self.window.hwnd()?.0, at, size);
        Ok(())
    }

    fn leaves(self, goes_on_for: Duration) {
        let _ = self.window.eval("window.leaves?.()");
        tauri::async_runtime::spawn(async move {
            sleep(goes_on_for).await;
            let _ = self.window.destroy();
        });
    }
}

fn hears(tells: &mpsc::Sender<Heard>, heard: Heard) {
    if tells.try_send(heard).is_err() {
        log::warn!("taskbar: a press was not taken");
    }
}

fn now() -> Moment {
    SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .ok()
        .and_then(|since| i64::try_from(since.as_millis()).ok())
        .and_then(Moment::at_epoch_ms)
        .unwrap_or_else(|| Moment::at_epoch_ms(0).expect("1970 can be written"))
}

fn menu(app: &AppHandle, language: Language) -> tauri::Result<Menu<tauri::Wry>> {
    let item =
        |id, said: Said<'_>| MenuItem::with_id(app, id, said.in_(language), true, None::<&str>);
    Menu::with_items(app, &[&item(OPENS, Said::Open)?, &item(QUITS, Said::Quit)?])
}

macro_rules! in_each_size {
    ($scale:expr, $at_100:literal, $at_125:literal, $at_150:literal, $at_200:literal) => {
        match $scale {
            ..1.125 => tauri::include_image!($at_100),
            ..1.375 => tauri::include_image!($at_125),
            ..1.75 => tauri::include_image!($at_150),
            _ => tauri::include_image!($at_200),
        }
    };
}

fn picture(face: Face, scale: f64) -> tauri::image::Image<'static> {
    match face {
        Face::Quiet => in_each_size!(
            scale,
            "./icons/taskbar/quiet-16.png",
            "./icons/taskbar/quiet-20.png",
            "./icons/taskbar/quiet-24.png",
            "./icons/taskbar/quiet-32.png"
        ),
        Face::Working => in_each_size!(
            scale,
            "./icons/taskbar/working-16.png",
            "./icons/taskbar/working-20.png",
            "./icons/taskbar/working-24.png",
            "./icons/taskbar/working-32.png"
        ),
        Face::Waiting => in_each_size!(
            scale,
            "./icons/taskbar/waiting-16.png",
            "./icons/taskbar/waiting-20.png",
            "./icons/taskbar/waiting-24.png",
            "./icons/taskbar/waiting-32.png"
        ),
        Face::Done => in_each_size!(
            scale,
            "./icons/taskbar/done-16.png",
            "./icons/taskbar/done-20.png",
            "./icons/taskbar/done-24.png",
            "./icons/taskbar/done-32.png"
        ),
        Face::Failed => in_each_size!(
            scale,
            "./icons/taskbar/failed-16.png",
            "./icons/taskbar/failed-20.png",
            "./icons/taskbar/failed-24.png",
            "./icons/taskbar/failed-32.png"
        ),
    }
}
