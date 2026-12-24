/// The operations of one domain, one line each: `fetch vault_sent_log::VaultSentLog;`. A line is the
/// operation's module, its entry in the catalogue and, in a test build, its types for the page, so
/// taking out the line and the file takes out the operation.
#[macro_export]
macro_rules! operations {
    ($seen:vis register for $reader:ty; $($kind:ident $file:ident::$operation:ident;)*) => {
        $(mod $file;)*

        $seen fn register(catalogue: &mut $crate::CatalogueBuilder, reader: &$reader) {
            $(catalogue.$kind::<$file::$operation>(reader.clone());)*
        }

        #[cfg(test)]
        $seen fn with_listed(
            page: ::atlas_contract::page_types::PageTypes,
        ) -> ::atlas_contract::page_types::PageTypes {
            page$(.$kind::<$file::$operation>())*
        }
    };
}
