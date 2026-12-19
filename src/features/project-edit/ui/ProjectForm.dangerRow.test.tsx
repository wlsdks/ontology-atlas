import { describe, expect, it, vi } from "vitest";
import { fireEvent, render as rtlRender, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import koMessages from "../../../../messages/ko.json";
import { TaxonomyProvider } from "@/features/taxonomy";
import type { Project } from "@/entities/project";
import { ProjectForm } from "./ProjectForm";

/** The dashed danger row renders only in edit mode with a delete handler. */

const project: Project = {
  slug: "ontology-atlas",
  name: "ontology-atlas",
  description: "Local-first ontology workbench",
  tags: [],
  stack: [],
  links: [],
  dependencies: [],
  screenshots: [],
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-07-17T00:00:00.000Z"),
};

function renderForm(props: Partial<Parameters<typeof ProjectForm>[0]> = {}) {
  return rtlRender(
    <IntlProvider locale="ko" messages={koMessages}>
      <TaxonomyProvider>
        <ProjectForm
          mode="edit"
          initialProject={project}
          allProjects={[project]}
          onSubmit={async () => {}}
          onCancel={() => {}}
          onDelete={async () => {}}
          {...props}
        />
      </TaxonomyProvider>
    </IntlProvider>,
  );
}

describe("ProjectForm danger row", () => {
  it("renders a dashed danger row with the delete action in edit mode", () => {
    renderForm();
    const row = screen.getByTestId("project-danger-row");
    expect(row.className).toContain("border-dashed");
    expect(screen.getByText(koMessages.settings.projectForm.actions.deleteRowTitle)).toBeInTheDocument();
    expect(
      screen.getByText(koMessages.settings.projectForm.actions.deleteRowCaption),
    ).toBeInTheDocument();
  });

  it("omits the danger row when no onDelete handler is provided", () => {
    renderForm({ onDelete: undefined });
    expect(screen.queryByTestId("project-danger-row")).not.toBeInTheDocument();
  });

  it("omits the danger row in create mode", () => {
    rtlRender(
      <IntlProvider locale="ko" messages={koMessages}>
        <TaxonomyProvider>
          <ProjectForm
            mode="create"
            allProjects={[]}
            onSubmit={async () => {}}
            onCancel={() => {}}
          />
        </TaxonomyProvider>
      </IntlProvider>,
    );
    expect(screen.queryByTestId("project-danger-row")).not.toBeInTheDocument();
  });

  it("deletes only after its own dialog is confirmed", async () => {
    const onDelete = vi.fn().mockResolvedValue(undefined);
    renderForm({ onDelete });

    fireEvent.click(screen.getByTestId("project-delete"));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("ontology-atlas");
    expect(screen.getByRole("alertdialog")).toHaveFocus();
    fireEvent.click(screen.getByTestId("project-delete-cancel"));
    await vi.waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());

    fireEvent.click(screen.getByTestId("project-delete"));
    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
    await vi.waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(onDelete).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("project-delete"));
    fireEvent.click(screen.getByTestId("project-delete-confirm"));
    await vi.waitFor(() => expect(onDelete).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});
