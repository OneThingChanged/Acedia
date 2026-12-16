import { expect, it } from "vitest";
import { hasSubmissionReceipt, sameSubmission } from "./chatSubmission";

it("only reconciles new user text in the original conversation", () => {
  const failure = { text: "정리\n1.", editable: "", conversationId: "c", after: 10, notSent: false };
  const user = { role: "user", kind: "text", sequence: 11, text: "정리\r\n1." } as const;
  expect(sameSubmission(user.text, failure.text)).toBe(true);
  expect(hasSubmissionReceipt(failure, "c", [user])).toBe(true);
  expect(hasSubmissionReceipt(failure, "other", [user])).toBe(false);
  expect(hasSubmissionReceipt({ ...failure, notSent: true }, "c", [user])).toBe(false);
  expect(hasSubmissionReceipt(failure, "c", [{ ...user, sequence: 10 }, { ...user, role: "assistant" },
    { ...user, text: user.text + "2." }])).toBe(false);
});
