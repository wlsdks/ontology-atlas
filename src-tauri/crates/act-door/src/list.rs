/// The operations of one domain, one line each: `fetch vault_sent_log::VaultSentLog;`. A line is the
/// operation's module, its entry in the catalogue and, in a test build, its types for the page, so
/// taking out the line and the file takes out the operation.
///
/// `register_typed` in place of `register` gives the types for the page under the feature `typescript`
/// too, for a crate whose operations another crate writes down for the page beside its own.
#[macro_export]
macro_rules! operations {
    ($seen:vis register for $reader:ty; $($kind:ident $file:ident::$operation:ident;)*) => {
        $(mod $file;)*

        $seen fn register(catalogue: &mut $crate::CatalogueBuilder, reader: &$reader) {
            $(catalogue.$kind::<$file::$operation>(reader.clone());)*
        }

        #[cfg(test)]
        $crate::operations! { @types $seen types; $($kind $file::$operation;)* }
    };
    ($seen:vis register_typed for $reader:ty; $($kind:ident $file:ident::$operation:ident;)*) => {
        $(mod $file;)*

        $seen fn register(catalogue: &mut $crate::CatalogueBuilder, reader: &$reader) {
            $(catalogue.$kind::<$file::$operation>(reader.clone());)*
        }

        #[cfg(feature = "typescript")]
        $crate::operations! { @types $seen types; $($kind $file::$operation;)* }
    };
    (@types $seen:vis types; $($kind:ident $file:ident::$operation:ident;)*) => {
        $seen fn with_listed(
            page: ::atlas_contract::page_types::PageTypes,
        ) -> ::atlas_contract::page_types::PageTypes {
            page$(.$kind::<$file::$operation>())*
        }
    };
}
