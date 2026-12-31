/** What a browser says of its system. A page reads it before the app or a choice tells it better. */
const chromeOn = (system: string) => `Mozilla/5.0 (${system}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36`;

export const ON_A_MAC = chromeOn("Macintosh; Intel Mac OS X 10_15_7");
export const ON_LINUX_X64 = chromeOn("X11; Linux x86_64");
export const ON_WINDOWS = chromeOn("Windows NT 10.0; Win64; x64");
export const ON_A_PHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
