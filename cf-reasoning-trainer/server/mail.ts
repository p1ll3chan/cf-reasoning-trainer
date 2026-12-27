// Plain-text email over SMTP with implicit TLS (port 465). Works with a Gmail app password as well as any mail provider,
// so there is no provider library. Only fixed subjects and server-written text are sent; the recipient is the one outside value.
import { randomUUID } from "node:crypto";
import type { Socket } from "node:net";
import { connect as connectTls } from "node:tls";
import type { Config } from "./config";

export type Mail = { to: string; subject: string; text: string };
export type Mailer = (mail: Mail) => Promise<void>;
export type SmtpOptions = { host: string; port: number; user: string; password: string; from: string; fromName: string };

const ADDRESS = /^[^\s<>"\\,;:()[\]\x00-\x1f\x7f-\uffff]+@[a-z0-9.-]+$/i;
const TIMEOUT_MS = 20_000;

export function createSmtpMailer(o: SmtpOptions, connect: () => Socket = () => connectTls({ host: o.host, port: o.port, servername: o.host })): Mailer {
  return ({ to, subject, text }) => new Promise<void>((resolve, reject) => {
    // Line breaks or brackets here could add recipients or headers.
    if (!ADDRESS.test(to) || /[^\x20-\x7e]/.test(subject)) { reject(new Error("mail_invalid")); return; }
    const message = [
      `From: ${o.fromName} <${o.from}>`, `To: <${to}>`, `Subject: ${subject}`, `Date: ${new Date().toUTCString().replace("GMT", "+0000")}`,
      `Message-ID: <${randomUUID()}@${o.from.split("@")[1]}>`, "MIME-Version: 1.0", "Content-Type: text/plain; charset=utf-8",
      "Content-Transfer-Encoding: 8bit", "Auto-Submitted: auto-generated", "", ...text.split(/\r?\n/),
    ].map(line => line.startsWith(".") ? `.${line}` : line).join("\r\n");
    // Each step waits for its reply code, then sends the next line.
    const steps: Array<[expected: string, send: string]> = [
      ["220", "EHLO mycpteam"],
      ["250", `AUTH PLAIN ${Buffer.from(`\0${o.user}\0${o.password}`).toString("base64")}`],
      ["235", `MAIL FROM:<${o.from}>`],
      ["250", `RCPT TO:<${to}>`],
      ["250", "DATA"],
      ["354", `${message}\r\n.`],
      ["250", "QUIT"],
    ];
    const socket = connect();
    let step = 0, buffer = "", settled = false;
    const finish = (error?: Error) => { if (settled) return; settled = true; clearTimeout(timer); if (error) { socket.destroy(); reject(error); } else { socket.end(); resolve(); } };
    // Errors name the step and code only: a server's reply text can repeat the address.
    const timer = setTimeout(() => finish(new Error(`mail_timeout_step_${step}`)), TIMEOUT_MS);
    socket.setEncoding("utf8");
    socket.on("error", error => finish(new Error(`mail_connection_${(error as { code?: string }).code ?? "failed"}`)));
    socket.on("close", () => finish(new Error(`mail_closed_step_${step}`)));
    socket.on("data", (chunk: string) => {
      buffer += chunk;
      if (buffer.length > 64_000) { finish(new Error("mail_reply_too_long")); return; }
      for (let end; !settled && (end = buffer.indexOf("\r\n")) >= 0;) {
        const line = buffer.slice(0, end); buffer = buffer.slice(end + 2);
        if (/^\d{3}-/.test(line)) continue; // more lines of the same reply follow
        const [expected, send] = steps[step];
        if (line.slice(0, 3) !== expected) { finish(new Error(`mail_refused_step_${step}_${line.slice(0, 3).replace(/\D/g, "")}`)); return; }
        socket.write(`${send}\r\n`);
        if (++step === steps.length) finish();
      }
    });
  });
}

export function configuredMailer(config: Config, fromName: string): Mailer | null {
  if (!config.SMTP_HOST) return null;
  return createSmtpMailer({ host: config.SMTP_HOST, port: config.SMTP_PORT, user: config.SMTP_USER!, password: config.SMTP_PASSWORD!, from: config.MAIL_FROM ?? config.SMTP_USER!, fromName });
}
