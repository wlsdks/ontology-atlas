# Korean collation tables

Generated code, not edited by hand: what the Korean collator has that the English one
(`../collation_data/README.md`, the same sources and generator) does not. The Korean tailoring
(Hanja under their readings), the script order (Hangul and Hanja before Latin) and two flags. The
root collation, the normalization tables and the rest are the English provider's, linked once.

To regenerate, in this folder:

    cargo install icu4x-datagen@2.4.0
    icu4x-datagen --format baked --use-separate-crates --no-internal-fallback \
      --deduplication retain-base-languages -l ko --attribute-filter 'collator=/^$/' \
      -m CollationTailoringV1 CollationReorderingV1 CollationMetadataV1 --out generated -W
    node extract.mjs generated && rm -r generated

The generator adds the two Chinese tailorings to any list of languages, about 300 KB nothing here
reads; `extract.mjs` keeps the Korean value of each table.
