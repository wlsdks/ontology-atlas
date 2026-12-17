# Collation tables of Korean, Japanese and Chinese

Generated code, not edited by hand: what each of the app's other languages has that English
(`../collation_data/README.md`, the same sources and generator) does not. That is its tailoring
(Hanja under their readings, kanji in the JIS order, hanzi by pinyin), its script order and its
flags. The root collation, the normalization tables and the rest are the English provider's, linked
once; a tailoring reads the root it was generated with, so regenerate all of them together.

To regenerate, in this folder, for each `language` of `ko`, `ja` and `zh`:

    cargo install icu4x-datagen@2.4.0
    icu4x-datagen --format baked --use-separate-crates --no-internal-fallback \
      --deduplication retain-base-languages --collation-root-han unihan \
      -l $language --attribute-filter 'collator=/^$/' \
      -m CollationTailoringV1 CollationReorderingV1 CollationMetadataV1 --out generated -W
    node extract.mjs $language generated && rm -r generated

The generator adds both Chinese tailorings to any list of languages; `extract.mjs` keeps the one
value of each table the language uses.
