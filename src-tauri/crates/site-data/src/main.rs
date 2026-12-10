//! The `site-data` program; the commands are described in `lib.rs`.

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let exit = site_data::run(
        &args,
        &mut std::io::stdin().lock(),
        &mut std::io::stdout().lock(),
        &mut std::io::stderr().lock(),
    );
    std::process::exit(exit.code());
}
