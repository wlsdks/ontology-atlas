import { act, fireEvent, render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { expect, it, vi } from "vitest";

import type { Project } from "@/entities/project";
import { TaxonomyProvider } from "@/features/taxonomy";
import koMessages from "../../../../messages/ko.json";
import { ProjectForm } from "./ProjectForm";

const project: Project = {
  slug: "storefront", name: "온라인 쇼핑몰", description: "고객이 상품을 둘러보고 결제한다",
  tags: [], stack: [], links: [], dependencies: [], screenshots: [],
  createdAt: new Date("2026-01-01T00:00:00.000Z"), updatedAt: new Date("2026-07-20T00:00:00.000Z"),
};
const { conflictTakeFile, conflictBackToMine } = koMessages.vaultWidgets.editor;

/** The form open on `project`, with a description typed, and `change` standing for the file read again. */
function typeADescription() {
  const onSubmit = vi.fn(async (..._saved: unknown[]) => {});
  const form = (now: Partial<Project>) => (
    <IntlProvider locale="ko" messages={koMessages}>
      <TaxonomyProvider>
        <ProjectForm mode="edit" initialProject={{ ...project, ...now }} allProjects={[project]} onSubmit={onSubmit} onCancel={() => {}} />
      </TaxonomyProvider>
    </IntlProvider>
  );
  const { rerender } = render(form({}));
  const description = screen.getByTestId("project-input-description");
  fireEvent.change(description, { target: { value: "내가 쓴 설명" } });
  return { onSubmit, description, change: (now: Partial<Project>) => rerender(form(now)) };
}

it("saves a typed field beside one an agent changed, without writing the old value back over it", async () => {
  const { onSubmit, change } = typeADescription();
  change({ name: "밖에서 바꾼 이름" });
  expect(screen.getByLabelText(koMessages.settings.projectForm.fields.name)).toHaveValue("밖에서 바꾼 이름");
  await act(async () => { fireEvent.click(screen.getByTestId("project-save-return-top")); });
  expect(JSON.stringify(onSubmit.mock.calls)).toContain("내가 쓴 설명");
  expect(JSON.stringify(onSubmit.mock.calls)).not.toContain(project.name);
});

it.each(["description", "owner", "tagsCsv"] as const)("says nothing is changed only until %s is typed in", (field) => {
  const same = koMessages.settings.projectForm.preview.noChanges;
  render(
    <IntlProvider locale="ko" messages={koMessages}>
      <TaxonomyProvider>
        <ProjectForm mode="edit" initialProject={project} allProjects={[project]} onSubmit={async () => {}} onCancel={() => {}} />
      </TaxonomyProvider>
    </IntlProvider>,
  );
  expect(screen.getByText(same)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(new RegExp(`^${koMessages.settings.projectForm.fields[field].replace(/[()]/g, "\\$&")}`)), { target: { value: "바꾼 값" } });
  expect(screen.queryByText(same)).toBeNull();
});

it("keeps both texts within reach when the typed field changed in the file", () => {
  const { onSubmit, description, change } = typeADescription();
  change({ description: "에이전트가 쓴 설명" });
  fireEvent.click(screen.getAllByRole("button", { name: conflictTakeFile })[0]!);
  expect(description).toHaveValue("에이전트가 쓴 설명");
  fireEvent.click(screen.getAllByRole("button", { name: conflictBackToMine })[0]!);
  expect(description).toHaveValue("내가 쓴 설명");
  expect(onSubmit).not.toHaveBeenCalled();
});
