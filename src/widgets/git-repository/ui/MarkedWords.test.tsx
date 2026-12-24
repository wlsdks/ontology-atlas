import { render } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { describe, expect, it, vi } from "vitest";

import en from "../../../../messages/en/atlasGit.json";
import ja from "../../../../messages/ja/atlasGit.json";
import ko from "../../../../messages/ko/atlasGit.json";
import zh from "../../../../messages/zh/atlasGit.json";
import { MarkedWords } from "./MarkedWords";

describe.each(Object.entries({ en, ko, ja, zh }))("the marks of a conflict in %s", (locale, atlasGit) => {
  it.each(["merge.howToResolve", "files.conflictNoAct"] as const)("stand as text in %s", (says) => {
    const onError = vi.fn();
    const { container } = render(
      <IntlProvider locale={locale} messages={{ atlasGit }} onError={onError}>
        <MarkedWords says={says} />
      </IntlProvider>,
    );
    expect([...container.querySelectorAll("span")].map((mark) => mark.textContent)).toEqual(["<<<<<<<", "=======", ">>>>>>>"]);
    expect(container.textContent).not.toMatch(/atlasGit|[{}]|code/);
    expect(onError).not.toHaveBeenCalled();
  });
});
