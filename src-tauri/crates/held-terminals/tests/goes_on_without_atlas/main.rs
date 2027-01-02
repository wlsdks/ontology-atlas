//! Real programs in real terminals, and a real holder: this file is that program too.

#[cfg(unix)]
mod scenes;

fn main() {
    #[cfg(unix)]
    scenes::play();
}
