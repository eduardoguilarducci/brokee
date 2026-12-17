/**
 * Business workflows: WHAT a broker wants done, independent of HOW a given
 * application does it. The navigation plan (registry) is the HOW and is learned
 * per application; this file is the WHAT and is written once.
 */
import type { ObjectiveId } from "./types";

export type BusinessWorkflow = {
  objective: ObjectiveId;
  label: string;
  /** At least one input from each group is required. */
  requires: string[][];
  /** Finishes with a consequential action (save / submit). Needs approval. */
  submits: boolean;
  /** Changes data in the application. */
  writes: boolean;
};

export const BUSINESS_WORKFLOWS: Record<ObjectiveId, BusinessWorkflow> = {
  find_customer: {
    objective: "find_customer",
    label: "Find the customer in the CRM",
    requires: [["phone", "full_name", "last_name"]],
    submits: false,
    writes: false,
  },
  read_record: {
    objective: "read_record",
    label: "Read the open record",
    requires: [],
    submits: false,
    writes: false,
  },
  fill_form: {
    objective: "fill_form",
    label: "Fill the form on screen (broker reviews and saves)",
    requires: [[]],
    submits: false,
    writes: false,
  },
  create_customer: {
    objective: "create_customer",
    label: "Create a customer record",
    requires: [["first_name", "full_name"], ["last_name", "full_name"]],
    submits: true,
    writes: true,
  },
  update_contact: {
    objective: "update_contact",
    label: "Update the customer's contact details",
    requires: [["phone", "email", "street"]],
    submits: true,
    writes: true,
  },
};

export function missingInputs(objective: ObjectiveId, inputs: Record<string, string>): string[] {
  const wf = BUSINESS_WORKFLOWS[objective];
  return wf.requires.filter((group) => group.length > 0 && !group.some((k) => (inputs[k] ?? "").trim())).map((g) => g.join(" or "));
}
