import { expect, it } from "vitest";
import { plainList, plainMoney } from "../server/plain-list";

it("the plain designs are valid in every language", () => {
  for (const l of ["en-IN", "hi-IN", "mr-IN", "bn-IN", "gu-IN", "pa-IN", "ta-IN", "te-IN", "kn-IN", "ml-IN", "od-IN"]) {
    expect(plainList("x", l)?.fields).toHaveLength(4);
    expect(plainMoney("x", l, "paid_or_not", "they_owe")?.kind).toBe("list");
    expect(plainMoney("x", l, "running", "i_owe")?.balance?.side).toBe("i_owe");
  }
});
