# The prompt behind the invoice session

One Claude agent (Sonnet) got this. It called our MCP server through a small command-line client that logged every call. The log is `invoice-session.jsonl`. Only the notes on how to use that client are left out here.

---

Our payments job converts invoices to US dollars every night, with nobody watching. Write a workflow for it: the input is like {"amount": 120000, "currency": "INR"}, and the answer is the amount in US dollars at the latest rate, rounded to whole dollars. Use the thousand-bad-days tools: find routes with search, prove the workflow, and fix it until it passes. Then run it for 5000 EUR and tell me the answer in two sentences.

...

Write each version of the workflow to its own file (v1.js, v2.js, ...). First write the version you would normally write and prove that; only then improve it from what prove tells you.
