# Release checks / 版本验证

From the repository root, install the test dependencies and run the isolated checks:

```sh
python -m pip install -r requirements-dev.txt
python -m pytest server -q
python server/test_ask.py
```

The server tests exercise invitations, session challenges, document permissions, consent, ingestion, publication, structured answers, announcements and collaboration. The retrieval checks use local fixtures. These checks do not require an AI service key.

For a browser check, start a fresh instance and follow the [example workshop](../examples/README.md). An administrator can read the sample vault immediately. A newly invited account should only see the documents the administrator grants; revoking that access should also remove the item from the account’s search results.
