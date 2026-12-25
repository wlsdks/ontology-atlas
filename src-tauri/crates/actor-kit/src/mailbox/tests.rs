use std::time::Duration;

use super::*;

const WAITING: usize = 4;

type Heard = Mailbox<u32, &'static str, &'static str>;

fn on_a_still_clock(test: impl Future<Output = ()>) {
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_time()
        .start_paused(true)
        .build()
        .unwrap();
    runtime.block_on(test);
}

async fn next(mailbox: &mut Heard) -> Next<&'static str, &'static str> {
    mailbox.next(None).await.0
}

#[test]
fn a_cell_passes_commands_and_commands_pass_lines() {
    on_a_still_clock(async {
        let (address, mut mailbox) = Heard::new(0, WAITING);
        let lines = mailbox.listen(WAITING);
        lines.send("said first").await.unwrap();
        address.commands.send("asked second").await.unwrap();
        address.cell.send_replace(7);

        assert_eq!(next(&mut mailbox).await, Next::Cell);
        assert_eq!(*mailbox.cell(), 7);
        assert_eq!(next(&mut mailbox).await, Next::Command("asked second"));
        assert_eq!(next(&mut mailbox).await, Next::Line("said first"));
    });
}

#[test]
fn a_program_that_talks_without_end_neither_grows_the_queue_nor_puts_a_deadline_off() {
    on_a_still_clock(async {
        let (_address, mut mailbox) = Heard::new(0, WAITING);
        let lines = mailbox.listen(WAITING);
        let said = lines.clone();
        let talking = tokio::spawn(async move { while said.send("again").await.is_ok() {} });
        tokio::time::sleep(Duration::from_millis(1)).await;
        assert_eq!(
            lines.capacity(),
            0,
            "[C2] a queue grew past its bound: whoever fills it waits"
        );

        let (_, now) = mailbox.next(None).await;
        let past = mailbox.next(Some(now)).await;
        assert_eq!(past.0, Next::Time);
        talking.abort();
    });
}

#[test]
fn a_deadline_is_told_when_it_passes_and_not_before() {
    on_a_still_clock(async {
        let (_address, mut mailbox) = Heard::new(0, WAITING);
        let start = Instant::now().into_std();
        let deadline = start + Duration::from_secs(5);
        let (next, now) = mailbox.next(Some(deadline)).await;
        assert_eq!(next, Next::Time);
        assert!(now >= deadline);
    });
}

#[test]
fn an_actor_nobody_can_command_ends_after_the_last_command_and_not_with_its_program() {
    on_a_still_clock(async {
        let (address, mut mailbox) = Heard::new(0, WAITING);
        let Address { cell, commands } = address;
        drop(mailbox.listen(WAITING));
        commands.send("last").await.unwrap();
        assert_eq!(next(&mut mailbox).await, Next::Command("last"));
        assert_eq!(next(&mut mailbox).await, Next::LinesEnded);
        let quiet = tokio::time::timeout(Duration::from_secs(60), mailbox.next(None)).await;
        assert!(quiet.is_err());

        drop((cell, commands));
        assert_eq!(next(&mut mailbox).await, Next::Closed);
    });
}

#[test]
fn a_program_is_heard_no_more_once_another_is_listened_to() {
    on_a_still_clock(async {
        let (_address, mut mailbox) = Heard::new(0, WAITING);
        let before = mailbox.listen(WAITING);
        before.send("of the first").await.unwrap();
        let now = mailbox.listen(WAITING);
        assert!(before.send("late").await.is_err());
        now.send("of the second").await.unwrap();
        assert_eq!(next(&mut mailbox).await, Next::Line("of the second"));
        mailbox.stop_listening();
        assert!(now.send("late").await.is_err());
    });
}
