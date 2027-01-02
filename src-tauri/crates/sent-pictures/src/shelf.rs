#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "the folder of the pictures is Atlas's own; each file is made under a new name and opened by its only one"
)]

use std::cmp::Reverse;
use std::collections::HashSet;
use std::ffi::OsStr;
use std::fs::{self, OpenOptions};
use std::io::{self, Read as _};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant, SystemTime};

use confined_files::fault_points::{Operation, perform, write_whole};
use confined_files::open_the_only_name;
use uuid::Uuid;

use crate::kind::PictureKind;

/// More than an agent's model takes, so that agent makes it smaller itself.
pub const LARGEST_PICTURE: usize = 10 * 1024 * 1024;
pub const MOST_DAYS: u32 = 30;
pub const MOST_BYTES: u64 = 500 * 1024 * 1024;
const DAY: Duration = Duration::from_hours(24);
/// A picture of an unsent message stays at least as long, whatever the clock said and however many were pasted.
const JUST_PASTED: Duration = Duration::from_hours(1);
const NAME_BEGINS: &str = "picture-";

#[derive(Debug, Clone, Copy)]
pub struct Limits {
    pub longest: Duration,
    /// Of all together, the oldest going first.
    pub bytes: u64,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            longest: DAY * MOST_DAYS,
            bytes: MOST_BYTES,
        }
    }
}

/// One that was kept.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct KeptPicture {
    pub file: PathBuf,
    /// No other one has it while Atlas runs.
    pub number: u32,
}

/// One that is shown again.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SentPicture {
    pub kind: PictureKind,
    pub bytes: Vec<u8>,
}

/// How much lies there.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Held {
    pub pictures: u64,
    pub bytes: u64,
}

/// The one folder of the pictures. Clones share it.
#[derive(Debug, Clone)]
pub struct SentPictures(Arc<Shelf>);

#[derive(Debug)]
struct Shelf {
    folder: PathBuf,
    limits: Limits,
    /// Held while files come and go.
    pasted: Mutex<Pasted>,
}

/// What was kept since Atlas started.
#[derive(Debug, Default)]
struct Pasted {
    count: u32,
    lately: Vec<(PathBuf, Instant)>,
}

struct Lying {
    file: PathBuf,
    bytes: u64,
    since: SystemTime,
}

impl SentPictures {
    /// Nothing is made or read before a picture is.
    pub fn in_folder(folder: PathBuf, limits: Limits) -> Self {
        Self(Arc::new(Shelf {
            folder,
            limits,
            pasted: Mutex::default(),
        }))
    }

    pub fn folder(&self) -> &Path {
        &self.0.folder
    }

    /// Keeps a picture where an agent can read it, and lets go of what is old or too much by now.
    pub fn keep(&self, picture: &[u8]) -> io::Result<KeptPicture> {
        let kind = PictureKind::of(picture).ok_or(io::ErrorKind::InvalidData)?;
        if picture.len() > LARGEST_PICTURE {
            return Err(io::ErrorKind::FileTooLarge.into());
        }
        let mut pasted = self.turn();
        make_own_folder(&self.0.folder)?;
        // One that was not written whole keeps its number.
        pasted.count += 1;
        let name = format!(
            "{NAME_BEGINS}{}.{}",
            Uuid::new_v4().simple(),
            kind.ends_in()
        );
        let file = self.0.folder.join(name);
        let mut options = OpenOptions::new();
        // For this account alone, from the moment it is there.
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        options.write(true).create_new(true);
        let opened = perform(Operation::Create, &file, || options.open(&file));
        let written = opened.and_then(|mut open| write_whole(&mut open, picture, &file));
        if let Err(why) = written {
            let _ = remove(&file);
            return Err(why);
        }
        pasted.lately.push((file.clone(), Instant::now()));
        self.let_go_of_the_old(&mut pasted);
        Ok(KeptPicture {
            file,
            number: pasted.count,
        })
    }

    /// The picture that a message names. `None` for a file that is not one of these, that is gone or past its days.
    pub fn read(&self, file: &Path) -> Option<SentPicture> {
        let kind = self.named(file)?;
        if !fs::symlink_metadata(self.folder()).ok()?.is_dir() {
            return None;
        }
        let open = open_the_only_name(file).ok()?;
        let facts = open.metadata().ok()?;
        if self.is_old(facts.modified().ok()?) {
            return None;
        }
        let most = u64::try_from(LARGEST_PICTURE).unwrap_or(u64::MAX);
        let mut bytes = Vec::new();
        open.take(most + 1).read_to_end(&mut bytes).ok()?;
        let is_whole = bytes.len() <= LARGEST_PICTURE && PictureKind::of(&bytes) == Some(kind);
        is_whole.then_some(SentPicture { kind, bytes })
    }

    /// Lets go of what is old or too much.
    pub fn tidy(&self) {
        self.let_go_of_the_old(&mut self.turn());
    }

    pub fn held(&self) -> io::Result<Held> {
        let lying = self.lying()?;
        Ok(lying.iter().fold(Held::default(), |held, one| Held {
            pictures: held.pictures + 1,
            bytes: held.bytes + one.bytes,
        }))
    }

    /// Deletes every picture. An error where one stays.
    pub fn delete_all(&self) -> io::Result<()> {
        let _turn = self.turn();
        let mut all = Ok(());
        for one in self.lying()? {
            let gone = remove(&one.file);
            all = all.and(gone);
        }
        all
    }

    fn turn(&self) -> MutexGuard<'_, Pasted> {
        self.0.pasted.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// O(pictures · log pictures).
    fn let_go_of_the_old(&self, pasted: &mut Pasted) {
        let lately = &mut pasted.lately;
        lately.retain(|(_, since)| since.elapsed() < JUST_PASTED);
        let just_pasted: HashSet<&Path> = lately.iter().map(|(file, _)| file.as_path()).collect();
        let Ok(mut lying) = self.lying() else {
            return;
        };
        let is_just_pasted = |one: &Lying| just_pasted.contains(one.file.as_path());
        lying.sort_by_key(|one| Reverse((is_just_pasted(one), one.since)));
        let mut bytes = 0;
        for one in &lying {
            bytes += one.bytes;
            let is_too_much = bytes > self.0.limits.bytes || self.is_old(one.since);
            if is_too_much && !is_just_pasted(one) {
                let _ = remove(&one.file);
            }
        }
    }

    fn is_old(&self, since: SystemTime) -> bool {
        let age = SystemTime::now().duration_since(since);
        age.is_ok_and(|age| age > self.0.limits.longest)
    }

    /// The kind that the name of one of these files tells.
    fn named(&self, file: &Path) -> Option<PictureKind> {
        let is_here = file.parent() == Some(self.folder());
        is_here.then(|| kind_of_name(file.file_name()?))?
    }

    /// The files of pictures in the folder, and nothing else that lies there.
    fn lying(&self) -> io::Result<Vec<Lying>> {
        let folder = &self.0.folder;
        match fs::symlink_metadata(folder) {
            Ok(facts) if facts.is_dir() => {}
            Ok(_) => return Err(io::ErrorKind::NotADirectory.into()),
            Err(why) if why.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
            Err(why) => return Err(why),
        }
        let mut lying = Vec::new();
        for entry in fs::read_dir(folder)? {
            let entry = entry?;
            if kind_of_name(&entry.file_name()).is_none() {
                continue;
            }
            // Of the entry itself, so no link is followed.
            let facts = match entry.metadata() {
                Err(why) if why.kind() == io::ErrorKind::NotFound => continue,
                facts => facts?,
            };
            if facts.is_file() {
                lying.push(Lying {
                    file: entry.path(),
                    bytes: facts.len(),
                    since: facts.modified()?,
                });
            }
        }
        Ok(lying)
    }
}

fn kind_of_name(name: &OsStr) -> Option<PictureKind> {
    let (id, ending) = name.to_str()?.strip_prefix(NAME_BEGINS)?.split_once('.')?;
    let is_id = Uuid::try_parse(id).is_ok_and(|uuid| uuid.simple().to_string() == id);
    is_id.then(|| PictureKind::of_ending(ending))?
}

fn remove(file: &Path) -> io::Result<()> {
    match perform(Operation::Remove, file, || fs::remove_file(file)) {
        Err(why) if why.kind() != io::ErrorKind::NotFound => Err(why),
        _ => Ok(()),
    }
}

/// On Windows it takes its rights from the folder of the app's data, which is the account's own.
fn make_own_folder(folder: &Path) -> io::Result<()> {
    let mut builder = fs::DirBuilder::new();
    builder.recursive(true);
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut builder, 0o700);
    perform(Operation::MakeFolder, folder, || builder.create(folder))?;
    if !fs::symlink_metadata(folder)?.is_dir() {
        return Err(io::ErrorKind::NotADirectory.into());
    }
    #[cfg(unix)]
    fs::set_permissions(folder, std::os::unix::fs::PermissionsExt::from_mode(0o700))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const PNG: &[u8] = b"\x89PNG\r\n\x1a\nthe rest";
    const JPEG: &[u8] = b"\xff\xd8\xff\xe0 and more";

    fn shelf(at: &Path) -> SentPictures {
        SentPictures::in_folder(at.join("sent-pictures"), Limits::default())
    }

    fn dated(file: &Path, age: Duration) {
        let open = OpenOptions::new().write(true).open(file).unwrap();
        open.set_modified(SystemTime::now() - age).unwrap();
    }

    #[test]
    fn a_picture_is_shown_again_after_a_start_and_nothing_else_is_taken() {
        let home = tempfile::tempdir().unwrap();
        let pictures = shelf(home.path());
        assert_eq!(pictures.held().unwrap(), Held::default());
        assert!(!pictures.folder().exists(), "looking makes no folder");
        let first = pictures.keep(PNG).unwrap();
        let second = pictures.keep(JPEG).unwrap();
        assert_eq!((first.number, second.number), (1, 2));
        let refused = |picture: &[u8]| pictures.keep(picture).unwrap_err().kind();
        assert_eq!(refused(b"<svg onload=x>"), io::ErrorKind::InvalidData);
        let large = [PNG, &vec![0; LARGEST_PICTURE]].concat();
        assert_eq!(refused(&large), io::ErrorKind::FileTooLarge);

        drop(pictures);
        let next = shelf(home.path());
        next.tidy();
        let shown = next.read(&first.file).unwrap();
        assert_eq!((shown.kind, &*shown.bytes), (PictureKind::Png, PNG));
        assert_eq!(next.read(&second.file).unwrap().kind, PictureKind::Jpeg);
        let after = next.keep(PNG).unwrap();
        assert_eq!(after.number, 1);
        assert_ne!(after.file, first.file);
    }

    #[test]
    fn what_is_past_its_days_goes_and_then_the_oldest_until_the_rest_fits() {
        let home = tempfile::tempdir().unwrap();
        let limits = Limits {
            bytes: 2 * PNG.len() as u64,
            ..Limits::default()
        };
        let start = || SentPictures::in_folder(home.path().join("sent-pictures"), limits);
        let before = start();
        let [old, within, second, third] = [(); 4].map(|()| before.keep(PNG).unwrap().file);
        assert!(old.exists(), "what was just pasted stays, past every limit");
        dated(&old, DAY * MOST_DAYS + Duration::from_mins(1));
        dated(&within, DAY * (MOST_DAYS - 1));
        dated(&second, DAY);

        let next = start();
        assert_eq!(next.read(&old), None, "not even before it is let go");
        assert!(next.read(&within).is_some());
        next.tidy();
        assert!(!old.exists() && !within.exists());
        assert!(second.exists() && third.exists());

        // One written while the clock was ahead does not push out those just pasted.
        let ahead = OpenOptions::new().write(true).open(&third).unwrap();
        ahead.set_modified(SystemTime::now() + DAY).unwrap();
        let just_pasted = [(); 2].map(|()| next.keep(PNG).unwrap().file);
        assert!(just_pasted.iter().all(|file| file.exists()));
        assert!(!second.exists() && !third.exists());
    }

    #[test]
    fn all_go_at_once_and_what_is_no_picture_of_atlas_stays() {
        let home = tempfile::tempdir().unwrap();
        let pictures = shelf(home.path());
        let kept = pictures.keep(PNG).unwrap().file;
        let other = pictures.folder().join("picture-of-me.png");
        fs::write(&other, PNG).unwrap();
        let bytes = PNG.len() as u64;
        assert_eq!(pictures.held().unwrap(), Held { pictures: 1, bytes });
        pictures.delete_all().unwrap();
        assert!(!kept.exists() && other.exists());
        assert_eq!(pictures.held().unwrap(), Held::default());
        assert_eq!(pictures.read(&kept), None);
        pictures.delete_all().unwrap();
    }

    #[test]
    fn only_a_picture_in_the_folder_is_read() {
        let home = tempfile::tempdir().unwrap();
        let pictures = shelf(home.path());
        let kept = pictures.keep(PNG).unwrap().file;
        let name = kept.file_name().unwrap();
        let outside = home.path().join(name);
        fs::write(&outside, PNG).unwrap();
        let folder = pictures.folder();
        let below = folder.join("below");
        fs::create_dir(&below).unwrap();
        fs::write(below.join(name), PNG).unwrap();
        for elsewhere in [
            outside.clone(),
            folder.join("..").join(name),
            below.join(name),
            folder.join("below/..").join(name),
            PathBuf::from(name),
        ] {
            assert_eq!(pictures.read(&elsewhere), None, "{}", elsewhere.display());
        }
        let text = folder.join(format!("{NAME_BEGINS}{}.png", Uuid::new_v4().simple()));
        fs::write(&text, "a secret").unwrap();
        assert_eq!(pictures.read(&text), None, "no picture by its bytes");
        fs::remove_file(&kept).unwrap();
        fs::hard_link(&outside, &kept).unwrap();
        assert_eq!(pictures.read(&kept), None, "a second name of another file");
    }

    #[cfg(unix)]
    #[test]
    fn only_this_account_reads_them_and_no_link_is_followed() {
        use std::os::unix::fs::{PermissionsExt as _, symlink};

        let home = tempfile::tempdir().unwrap();
        let pictures = shelf(home.path());
        fs::create_dir(pictures.folder()).unwrap();
        let open = fs::Permissions::from_mode(0o755);
        fs::set_permissions(pictures.folder(), open).unwrap();
        let kept = pictures.keep(PNG).unwrap().file;
        let mode = |path| fs::metadata(path).unwrap().permissions().mode() & 0o777;
        assert_eq!((mode(pictures.folder()), mode(&kept)), (0o700, 0o600));

        let outside = home.path().join("outside.png");
        fs::write(&outside, PNG).unwrap();
        fs::remove_file(&kept).unwrap();
        symlink(&outside, &kept).unwrap();
        assert_eq!(pictures.read(&kept), None);
        pictures.delete_all().unwrap();
        assert!(outside.exists());

        // Where the folder itself leads elsewhere nothing is written, counted or deleted.
        let elsewhere = home.path().join("elsewhere");
        fs::rename(pictures.folder(), &elsewhere).unwrap();
        let there = elsewhere.join(format!("{NAME_BEGINS}{}.png", Uuid::new_v4().simple()));
        fs::write(&there, PNG).unwrap();
        symlink(&elsewhere, pictures.folder()).unwrap();
        assert!(pictures.keep(PNG).is_err());
        assert!(pictures.held().is_err() && pictures.delete_all().is_err());
        assert!(there.exists());
        let through = pictures.folder().join(there.file_name().unwrap());
        assert_eq!(pictures.read(&through), None);
    }
}
