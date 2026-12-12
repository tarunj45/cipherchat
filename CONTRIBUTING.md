# Contributing

Start the local stack using the [README](README.md). Open a pull request with the user flow you changed and the checks you ran. Changes to ciphertext handling, identity verification, authorization, or delivery semantics need the affected tests and a threat-model update.

Keep migrations append-only after release. Use isolated test data. Keep provider credentials in ignored environment files or the appropriate secret manager.
