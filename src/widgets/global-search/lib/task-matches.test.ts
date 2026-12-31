import { expect, it } from "vitest";

import { tasksNamed, type SearchTask } from "./task-matches";

const task = (id: string, name: string, project = "web-shop", branch = id): SearchTask => ({ id, name, project, branch, address: { to: "/$locale/work-status/", search: { task: id } } });
const tasks = [task("refund", "환불 수수료를 계산해 줘"), task("fix-coupon", "할인 쿠폰을 장바구니에 넣어 줘"), task("login", "Polish the login screen", "atlas")];
const found = (query: string) => tasksNamed(query, tasks).rows.map(({ task: { id }, foundBy }) => (foundBy ? `${id} by ${foundBy}` : id));

it.each([
  ["쿠폰", ["fix-coupon"]],
  ["ㅋㅍ", ["fix-coupon"]],
  ["쿠포", ["fix-coupon"]],
  ["LOGIN polish", ["login"]],
  ["fix-cou", ["fix-coupon by fix-coupon"]],
  ["web-shop", ["refund", "fix-coupon"]],
  ["atlas login", ["login"]],
  ["결제", []],
  [" ", []],
])("finds the tasks that %j names", (query, ids) => {
  expect(found(query)).toEqual(ids);
});

it("shows five at most and counts them all, those named so first", () => {
  const many = [task("branch", "Other", "shop", "coupon"), ...Array.from({ length: 7 }, (_, at) => task(`t${at}`, `Coupon ${at}`))];
  const { rows, total } = tasksNamed("coupon", many);
  expect([rows.length, total, rows[0]!.task.id]).toEqual([5, 8, "t0"]);
});
