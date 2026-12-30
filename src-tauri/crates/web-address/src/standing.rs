/// The address of the page that stands in a tab. WebKit names the page that was asked for before it has
/// answered, so a page could wear the name of one that never comes: what it names counts once that page came.
#[derive(Debug, Default)]
pub struct StandingAddress {
    address: String,
    has_come: bool,
    /// Atlas asked for a page that has not begun to load, and WebKit names that one whatever comes meanwhile.
    is_asked: bool,
}

impl StandingAddress {
    pub fn asks(&mut self) {
        self.is_asked = true;
    }

    pub fn begins(&mut self) {
        self.is_asked = false;
    }

    /// A page took the place of the one before, while WebKit names `named`.
    pub fn comes(&mut self, named: &str) {
        self.has_come = true;
        self.address.clear();
        if !self.is_asked {
            self.address.push_str(named);
        }
    }

    /// Nothing loads: a page changes its own address without a load.
    pub fn rests(&mut self, named: &str) {
        if self.has_come && self.address != named {
            named.clone_into(&mut self.address);
        }
    }

    /// `None` while no page has come. Empty while the one that stands cannot be named.
    pub fn read(&self) -> Option<&str> {
        self.has_come.then_some(self.address.as_str())
    }
}
