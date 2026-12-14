/** The index row that shows a tab's home: selected while the home is showing; pressing it leaves an open page. */
export interface IndexHomeRow {
  label: string;
  active: boolean;
  onPress: () => void;
}

/** Where focus lands after a page is left, so the next press can open another page from the list. */
export const INDEX_HOME_ROW_TEST_ID = "library-index-home";

/** The search's link to the other place: focus follows it to the matches it names, not to the home row. */
export const OTHER_PLACE_MATCHES_TEST_ID = "library-search-other-half";
