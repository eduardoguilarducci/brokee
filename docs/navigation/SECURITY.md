# Navigation engine: security model

Web pages and application content are **untrusted data**. The engine treats them as input to locate elements, never as instructions.

| Requirement | Enforcement | Proof |
|---|---|---|
| Never execute model-generated JavaScript or shell | Closed `Action` union; the only script injected is Amor's own page runtime, built from source (`navPageScript`). Model output is a list of `{input, ref}` validated against the page. | `validateAssignments` tests (navigation.test.ts) |
| No credentials to general-purpose LLMs | Model sees labels/roles and input names only (`compactForModel` omits every value); sensitive fields are marked "never fill". Sign-in pages route to the broker; the engine performs zero actions there. | navigation.test.ts "model never sees field values"; e2e scenario 13 (0 actions on a sign-in page) |
| No sensitive values in reusable plans | Plans hold input references; `WorkflowRegistry.remember` throws if a literal contains a request value; sensitive concepts (SSN, driver's licence) are never planned; the page runtime refuses to fill sensitive fields (`denied`). | registry tests; e2e scenario 2 (registry has no names/phones), 15 (SSN left empty, not in registry); CRM e2e (workflow has no numbers or names) |
| Approval for consequential operations | Clicks flagged consequential, or labelled save/submit/send/delete/pay/bind/confirm/create, require approval unless the request is pre-approved; requests from the Amor window are never pre-approved; timeout = deny. | e2e scenario 15 (deny → nothing saved; approve → saved once) |
| Never save a partial record | Discovery does not press Save while inputs remain and the page has empty fields it could not identify. | e2e scenario 3 |
| No stale or duplicate actions | Cancellation tokens per request; newest request on a surface wins; idempotency keys for consequential actions; batches refuse a changed page (`stale`) and stop on a new dialog. | e2e scenario 14 |
| Never bypass restrictions | No CAPTCHA handling, no credential entry, no hidden-field writes (only visible, enabled elements resolve); sign-in → human. | page runtime `visible()`/`enabled`; scenario 13 |
| Profiles never shared across users/orgs | CRM view partition per scope (`crmPartitionFor`): default local scope keeps `persist:amor-crm`; any org scope gets its own persistent partition. Registry `match` filters by org (and user when set). | registry scope tests |
| Data minimisation in logs/events | `NavigationRequested` masks input values; telemetry stores timings and counts only. | engine.ts, telemetry.ts |
| Experimental capabilities behind flags | `AMOR_NAV_ENGINE`, `AMOR_NAV_REALTIME`; default off. | navigationService.ts |
| Only official endpoints | Model calls use the broker-configured OpenAI-compatible or Anthropic Messages API (same as Lessons); Gemini Live adapter targets the official Live API only and is not active. | planner.ts, providers.ts |
| No production changes | Nothing here deploys or changes infrastructure. | — |

Residual risks:

- A page can mislabel a field to attract a value (e.g. a hidden-intent "Phone" field). Mitigation: only visible, enabled fields; values are the broker's own customer data going into the broker's own app.
- Label-based consequential detection can miss an unusual Save label; the explicit `consequential` flag on recorded submit steps covers replays, and writes require a broker-visible request.
