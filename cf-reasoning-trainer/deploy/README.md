# Deploying to a VPS

The app runs on one Ubuntu 24.04 server. The setup is:

- **Caddy** handles HTTPS, with free certificates.
- **The app** runs as a systemd user service for an unprivileged `cpteam` user, listening on 127.0.0.1:5000.
- **The database** is Neon PostgreSQL. Its connection string lives in `.env.production`, which git ignores.

You need a full Linux machine rather than a container host. The workspace's **Run samples** feature compiles code inside a bubblewrap sandbox, under `systemd-run --user` limits.

## One-time setup

1. **Create a server.** Use Ubuntu 24.04 with at least 2 GB of RAM and your SSH key. Examples: Hetzner CX22, or a free Oracle Cloud Ampere VM.
2. **Point `APP_ORIGIN` at your site.** In `.env.production`, set it to `https://<IP with dashes>.sslip.io`. For example, a server at 203.0.113.7 needs `https://203-0-113-7.sslip.io`. If you have your own domain, use `https://your.domain` instead, and point a DNS A record at the server.
3. **Prepare the server:**

   ```bash
   ssh root@SERVER 'bash -s' < deploy/setup-server.sh
   ```

   The repository is private, so the first run makes a deploy key on the server, prints it and stops. Add it as a **read-only** deploy key. Either use GitHub: the repository's Settings, then Deploy keys, then Add deploy key, with "Allow write access" left off. Or run this:

   ```bash
   ssh root@SERVER 'cat /home/cpteam/.ssh/cpteam_deploy.pub' > cpteam_deploy.pub
   gh repo deploy-key add cpteam_deploy.pub --repo p1ll3chan/cf-reasoning-trainer --title cpteam-server
   ```

   Then run the setup command again. It clones over SSH with that key, and GitHub's host keys come from its HTTPS API.

## Every deploy

Run this from `cf-reasoning-trainer/`:

```bash
deploy/deploy.sh root@SERVER                    # sslip.io name from the IP
SITE=your.domain deploy/deploy.sh root@SERVER   # own domain
```

The deploy runs these steps:

1. copies `.env.production` to the server, readable only by the `cpteam` user;
2. writes the Caddy site;
3. resets the server's checkout to `origin/main`;
4. runs `npm ci` and the build;
5. applies migrations, after checking the database identity;
6. restarts the service;
7. waits for `https://SITE/api/csrf` to answer.

**Only what is on `main` is deployed**, so merge first.

## A Vercel address

The public address can be a free `vercel.app` name that forwards to this server. Nothing else runs on Vercel.

1. Import the repository in Vercel with **Root Directory** `vercel-link` and **Framework Preset** Other. `vercel-link/vercel.json` holds the server's address.
2. Make a secret with `openssl rand -base64 48`. Set it as `PROXY_SECRET` in the Vercel project (Production) and redeploy.
3. In `.env.production`, set the same `PROXY_SECRET`, and set `APP_ORIGIN` to the Vercel address. Deploy again.

The server then accepts sign-ins only from the Vercel address, sends people who open its own address there, and applies limits to each visitor's own address. The secret is what stops others from faking that address. Everyone signs in again, and statement helper users download the helper again.

## Password reset emails

Reset links go out over SMTP with TLS (port 465). Without these settings the forgot-password page asks people to use the contact page instead.

1. **Get a mailbox to send from.** Without your own domain, make a Gmail account for the site, turn on 2-Step Verification, and create an [app password](https://myaccount.google.com/apppasswords). With a domain, use any email provider's SMTP details.
2. **Add the settings to `.env.production`:**

   ```
   SMTP_HOST=smtp.gmail.com
   SMTP_USER=the-site-mailbox@gmail.com
   SMTP_PASSWORD=the app password, without spaces
   ```

   Set `MAIL_FROM` too if the sender differs from `SMTP_USER`.
3. **Run `deploy/deploy.sh root@SERVER` once by hand**, because automatic deploys never carry settings.
4. **Test it** with your own account from the forgot-password page. If nothing arrives, look for `mail_failed` in the logs.

## Automatic deploys

`.github/workflows/deploy.yml` deploys `main` whenever a change under `cf-reasoning-trainer/` lands there. It runs the type check and the tests first, and deploys only if they pass. You can also start it by hand from the repository's Actions tab ("Deploy", then "Run workflow").

The workflow never sees `.env.production`. The server keeps the copy that the first manual deploy put there. To change production settings, edit your local file and run `deploy/deploy.sh root@SERVER` once by hand.

One-time setup, after the first manual deploy works:

```bash
ssh-keygen -t ed25519 -N "" -C github-actions -f ~/.ssh/cpteam_actions
ssh root@SERVER 'cat >> /root/.ssh/authorized_keys' < ~/.ssh/cpteam_actions.pub
gh secret set DEPLOY_HOST --repo p1ll3chan/cf-reasoning-trainer --body SERVER_IP
gh secret set DEPLOY_SSH_KEY --repo p1ll3chan/cf-reasoning-trainer < ~/.ssh/cpteam_actions
ssh-keyscan -t ed25519 SERVER_IP | gh secret set DEPLOY_KNOWN_HOSTS --repo p1ll3chan/cf-reasoning-trainer
```

Until `DEPLOY_HOST` is set, the workflow runs the tests and skips the deploy. To turn automatic deploys off, delete that secret or disable the workflow in the Actions tab.

## AWS Lightsail

Lightsail works as the server: Ubuntu 24.04 (OS Only), the 2 GB plan with IPv4, in Singapore next to the database. Attach a static IP on the instance's Networking tab, and add HTTPS (443) to its IPv4 firewall.

Lightsail logs you in as `ubuntu`, while these scripts log in as `root`. Allow root logins with the same key once:

```bash
ssh -i KEY.pem ubuntu@SERVER_IP 'sudo cp ~/.ssh/authorized_keys /root/.ssh/authorized_keys'
```

## Operating

- **Logs:**

  ```bash
  ssh root@SERVER 'sudo -iu cpteam journalctl --user -u cpteam -n 100'
  ```

- **Status:**

  ```bash
  ssh root@SERVER 'sudo -iu cpteam XDG_RUNTIME_DIR=/run/user/$(id -u cpteam) systemctl --user status cpteam'
  ```

- **Backups:** Neon's free plan keeps 6 hours of history. Take a Neon snapshot before risky migrations.
