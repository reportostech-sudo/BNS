Use bns.ostech.com.np for development. Commit development changes to the BNS GitHub repository. Successful main-branch checks publish the tested Docker image to GHCR. Protect main and restrict package write access to trusted release publishers. The production VPS needs a Linux amd64 Docker host with Compose, Buildx, systemd and Python 3. Production uses a separate PostgreSQL database, HTTPS origin and persistent data directory.

On the production host, place production.compose.yaml (named compose.yaml) and update-production.py under /opt/bns. Set the directory and deployment files writable only by the operator. Create runtime.env from .env.production.example using production credentials. Configure the reverse proxy to forward HTTPS to localhost:3000. Log in to GHCR on this host with read-only package access for private images.

From /opt/bns, create updates/inbox and data. Give container UID 1000 write access to inbox and data. Keep updates itself owned by root and readable by UID 1000. Create updater.env containing UPDATE_IMAGE=ghcr.io/owner/repository and UPDATE_HOST_DIR=/opt/bns/updates, substituting the lowercase repository name. Create production-image.env containing APP_IMAGE=ghcr.io/owner/repository@sha256:... using the digest of the initial tested release. Start with docker compose --env-file production-image.env up -d. Always use this env file for manual Compose operations.

Install bns-update.service and bns-update.timer in /etc/systemd/system. Run systemctl daemon-reload and systemctl enable --now bns-update.timer. The host polls the registry every 30 seconds. A director can install the displayed digest under Settings & access → Software updates. The host independently checks that the requested digest still matches the tested channel and waits for the container readiness check before recording the new image. See journalctl -u bns-update.service for errors. Application restarts briefly interrupt requests.

Before first use, exercise the update on a staging VPS with a separate database and persistent media. Maintain tested database and media backups. Reverting an image after a failed readiness check does not reverse database migrations. Use backward-compatible migrations for this update path.

## Manual deployment with Git pull

Use this workflow if you want the VPS to pull source from GitHub and build its own Docker image. It uses the existing `/opt/bns/compose.yaml`, `runtime.env`, PostgreSQL database, and `data` directory. The VPS needs Git and Docker Compose with support for `up --wait`. The commands assume the existing Docker Compose deployment described above.

### Set up the VPS once

If `/opt/bns/source` already exists, check whether it is the BNS checkout.

```sh
sudo git -C /opt/bns/source rev-parse --show-toplevel
sudo git -C /opt/bns/source remote get-url origin
sudo git -C /opt/bns/source status -sb
```

Reuse it if the top-level path is `/opt/bns/source`, the remote is `reportostech-sudo/BNS`, and the working tree is clean on `main`. If the directory holds other files, leave it in place and use a new path such as `/opt/bns/source-git` in the clone and deploy commands. Clone only if you need a new checkout.

```sh
sudo git clone --branch main https://github.com/reportostech-sudo/BNS.git /opt/bns/source
```

### Deploy each update

On your development computer, commit your changes to `main` and run `git push origin main`. On the VPS, pull into your checkout and confirm the deployment script arrived.

```sh
source_dir=/opt/bns/source
sudo git -C "$source_dir" pull --ff-only origin main &&
  sudo test -f "$source_dir/deploy/deploy-from-git.sh"
```

Confirm that your PostgreSQL and media backups are current. On the first manual deployment, disable the registry updater timer if it is installed and let any update already in progress finish.

```sh
sudo systemctl disable --now bns-update.timer
```

Deploy from the checkout you just pulled.

```sh
sudo bash "$source_dir/deploy/deploy-from-git.sh"
```

The script builds from the committed source, tags the image with the commit SHA, and waits for the app's Docker readiness check. If `production-image.env` is missing on the first manual deployment, it saves the image from the running `app` container as the rollback target. It creates or updates `production-image.env` after readiness succeeds. If activation fails, it attempts to restore the previous image.

```sh
cd /opt/bns
sudo cat production-image.env
sudo docker compose --env-file production-image.env ps
curl --fail --silent --show-error http://127.0.0.1:3000/health/ready
```

If the deployment fails, check `sudo docker compose --env-file production-image.env logs --tail=80 app` from `/opt/bns`. After a successful deployment, open the production site and verify the feature you updated.

## Publish a release from the development computer

1. Open Source Control in VS Code and select **Push**. Sign in to GitHub if prompted. In a terminal with GitHub credentials configured, the equivalent command from the repository is `git push origin main`. Run `git rev-parse HEAD` to get the full commit SHA.
2. Open [Application checks](https://github.com/reportostech-sudo/BNS/actions/workflows/checks.yml) and select the run for that commit on `main`. Wait for both **test** and **publish** to succeed. If either fails, open the failed step. Successful publishing makes the release available for a director to install.

## Install on the production VPS

If the VPS uses the Compose and systemd setup above, record the currently installed image from `/opt/bns/production-image.env` and confirm you have a current PostgreSQL backup and a matching backup of `/opt/bns/data`.

Use these read-only checks on the VPS to confirm the expected image is available. Replace `FULL_COMMIT_SHA` with the commit SHA from GitHub. The two registry digests should match before you install.

```sh
cd /opt/bns
sudo docker compose --env-file production-image.env ps
sudo cat production-image.env
sudo -H docker buildx imagetools inspect ghcr.io/reportostech-sudo/bns:tested --format '{{.Manifest.Digest}}'
sudo -H docker buildx imagetools inspect ghcr.io/reportostech-sudo/bns:FULL_COMMIT_SHA --format '{{.Manifest.Digest}}'
```

Sign in to the production app as a director. Open **Settings & access → Software updates** and choose **Install tested release** for the matching digest. The button displays the first 12 characters after `sha256:`. The updater checks the registry every 30 seconds when idle and restarts the app during installation.

After installation, confirm the pinned image matches the tested digest and check readiness. Then open the production site and verify the feature you deployed.

```sh
cd /opt/bns
sudo cat production-image.env
sudo docker compose --env-file production-image.env ps
curl --fail --silent --show-error http://127.0.0.1:3000/health/ready
```

## Diagnose a missing or failed update

```sh
cd /opt/bns
sudo systemctl list-timers --all bns-update.timer
sudo systemctl status bns-update.timer bns-update.service --no-pager
sudo journalctl -u bns-update.service -n 80 --no-pager
sudo cat /opt/bns/updates/status.json
```

The timer should be active. The one-shot update service normally goes inactive between polls.

- **The tested digest still matches the installed digest.** Check that the GitHub **publish** job completed for the intended commit.
- **Registry access is denied.** For a private package, run `sudo -H docker login ghcr.io -u YOUR_GITHUB_USERNAME` on the VPS. Paste a GitHub classic token with `read:packages` at the password prompt. The updater runs as root and needs access to that login. [GitHub Container registry authentication](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry#authenticating-to-the-container-registry)
- **The panel is waiting or says updates are disabled.** Check the timer, the `/opt/bns/updates` mounts and permissions, and the compose environment settings above. The deployment expects the updater, Docker Compose, and the running app to use the same `/opt/bns` installation.
- **Installation fails its readiness check.** The updater attempts to restore the previous image. Check the updater journal, the pinned image, and `sudo docker compose --env-file production-image.env logs --tail=80 app` before retrying.
