import { expect, it } from "vitest";
import { loadTenantsDemoDoc, loadTenantsDemoReply } from "../src/lib/tenantsDemo";
import { EXAMPLE_NOW, EXAMPLE_SAYBACK } from "../src/shop/example";
import { addStep, pendingReply, startPending } from "../src/shop/pending";
import { buildSayBack } from "../src/shop/sayback";

it("the recorded voice in the example says what the app itself would say", () => {
  const doc = loadTenantsDemoDoc();
  const p = addStep(startPending("example", doc, {}), loadTenantsDemoReply(), EXAMPLE_NOW);
  expect(buildSayBack(p.doc, p.data, pendingReply(p), EXAMPLE_NOW).spoken).toBe(EXAMPLE_SAYBACK);
});
