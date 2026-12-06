# Reject saves based on stale revisions

Browser and MCP saves specify the saved revision they were based on. A shared commit path checks that revision and commits the validated change as one coordinated operation so even simultaneous saves against the same revision cannot silently overwrite one another.

The first successful save becomes the current revision. A stale save reports a conflict, leaves the current revision in place, and preserves the proposed change for review or retry. This applies even when the changes affect different parts of the saved circuit, such as a browser layout change and an MCP wiring change.

The browser retains a conflicting draft across reloads. The user can open the latest saved revision or save the draft as a separate circuit with a new ID. MCP returns the rejected edit for deliberate retry against a reviewed revision. The first milestone uses this recovery flow in place of automatic merging.
