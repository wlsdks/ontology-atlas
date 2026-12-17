# English collation tables

Generated code, not edited by hand. It is the data `icu_collator` builds the English collator on:
the root collation, the normalization tables the collator uses, and no tailoring (English orders by
the root). Source: CLDR 49.0.0 and the ICU `release-79.1rc` export, the defaults of
`icu4x-datagen` 2.4.0. Nothing here is read at run time from a file or the network; the tables are
in the binary. The data is Unicode 18's. Against Node 24.16 (ICU 78.3, Unicode 17, CLDR 48), 12 of
the 101,995 neighbouring pairs of unified ideographs differ in `en`, `ko` and `ja`: characters of
Extensions B to F, assigned long before Unicode 18, whose radical and stroke placement changed. In
`zh` 103 differ, where the pinyin order changed. No newly assigned code point is among them.

`--collation-root-han unihan` orders Han characters by radical and stroke, as a JavaScript runtime
does. The generator's own default, by code point, is 349 KB smaller and misplaces the rare ones in
every language.

To regenerate, in two runs into empty directories (the second replaces one file of the first), in
bash, which splits `$common` into words where zsh would not:

    cargo install icu4x-datagen@2.4.0
    common="--format baked --use-separate-crates --no-internal-fallback \
            --deduplication retain-base-languages --collation-root-han unihan -l en"
    icu4x-datagen $common \
      -m CollationRootV1 CollationTailoringV1 CollationDiacriticsV1 CollationJamoV1 \
         CollationMetadataV1 CollationReorderingV1 CollationSpecialPrimariesV1 \
         NormalizerNfdDataV1 NormalizerNfdTablesV1 NormalizerNfdSupplementV1 \
      --out first -W
    icu4x-datagen $common --attribute-filter 'collator=/^posix$/' \
      -m CollationTailoringV1 --out second -W
    cp first/* collation_data/ && cp second/collation_tailoring_v1.rs.data collation_data/

The second run is the tailoring table with every language's tailoring left out: the ones that
remain belong to Chinese scripts and to a POSIX variant of US English, and none is read for `en`.
One attribute filter covers every collation table, so a single run would drop the defaults the
others need.
