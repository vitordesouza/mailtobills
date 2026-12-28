# MailToBills

**Forward invoices as they arrive. Send your accountant one ZIP at the end of the month.**

[Try the interactive demo](https://mailtobills.com/#exemplo) · [Download the sample ZIP](https://mailtobills.com/exemplo/2026-01.zip) · [Guia em português](README.pt-PT.md)

[![MailToBills in Portuguese, showing a monthly folder of invoices and the link to the interactive example](docs/assets/mailtobills.png)](https://mailtobills.com/)

An invoice and a brochure arrive in the same email. A receipt arrives separately, with no fields filled in. What should the accountant get?

In the demo, choose **Fatura.pdf**, check the €24.90 total and press **Confirmar dados**. Open the ZIP. Both original PDFs appear in `manifest.csv`. Only the invoice has a confirmed row in `registos.csv`. The brochure stays in the archive.

The example uses a fictional Portuguese business and runs without an account. The [app](https://app.mailtobills.com/) accepts invited accounts. The free plan includes manual entry and ZIP export. Premium adds optional assisted reading for €5.99 per month including VAT in Portugal. Subscriptions are not yet on sale. Paddle payments are limited to local sandbox testing.

## How the archive works

- **Intake.** Each account has a private forwarding address. [The inbox](src/inbox.ts) checks the sender and recipient, validates the attachments and processes a message as a unit. Retrying a delivery keeps a single copy.
- **Storage.** [The archive](src/store.ts) groups documents by the month they arrived in Lisbon. An invoice issued in December and received in January belongs in January. SQLite stores records per account. The [original PDF](src/original.ts) lives separately and its bytes are checked against its hash.
- **Review.** One attachment can contain several invoices. People can enter fields by hand or authorize an assisted [reading](src/readings.ts) for one PDF. The [verification code](src/verify.ts) compares evidence from the document, including Portuguese fiscal QR codes. The user decides which records to confirm.
- **Handover.** [The exporter](src/export.ts) deduplicates selected originals, writes the manifest and confirmed records, and verifies the ZIP. The [demo generator](scripts/example.ts) calls this same exporter during the build.

## Run the demo locally

Use Node.js 24.22.2, pnpm 12.30.1 and the Info-ZIP `zip` and `unzip` commands.

```sh
git clone https://github.com/vitordesouza/mailtobills.git
cd mailtobills
pnpm install --frozen-lockfile
pnpm exemplo
```

Open `output/MailToBills/index.html` in a browser. All the example documents and fonts are bundled locally. No API keys, email delivery or model calls are needed.

Run `pnpm test` to validate the design links, check TypeScript, build the interface and run the test suite. For an isolated Linux build, run `docker build -t mailtobills .`. The [Portuguese guide](README.pt-PT.md) covers a full local instance with a separate test mailbox.

## Engineering notes

**When is a suggested value good enough?** An early extraction experiment used 50 held-out PDFs. The date, number and total matched together in 41 of 47 verifiable cases. Including currency, 33 of 43 matched. The different denominators reflect the fields available on each original. These are results from one private sample. The [evaluation report](poc/holdout.md) explains the errors and limits. This is why the export requires confirmation.

**What happens when something fails?** [Integration tests](tests/mail.test.ts) exercise duplicate deliveries, account boundaries and the separation between the demo and the signed-in app. [Recovery tests](tests/backup.test.ts) check for missing originals, tampering and sessions surviving a restore. The [operations guide](DEPLOY.md) describes the single-writer deployment, release checks and optional encrypted backups.

**Where does the interface come from?** The [Elyx design files](design/flows/beta.elyx) share tokens with the [web build](scripts/build-web.ts). The [public tour](src/web/tour.ts) and private archive share the same document reader. The demo can be served as static files without access to anyone’s inbox.

This repository contains the current product. The [first implementation](https://github.com/vitordesouza/mailtobills-legacy) is retained for reference.
