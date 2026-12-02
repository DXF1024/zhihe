# Zhihe · A knowledge base for communities

[中文](README.md) · [Quick start](#quick-start) · [Example vault](examples/README.md) · [MIT](LICENSE)

Zhihe is a self-hosted knowledge base for meetups, study groups and professional communities. After a session, members can find the original notes, discover who contributed an idea and post a request to collaborate. The application interface and the included example vault are in Chinese.

## Follow an idea back to a person

The fictional Paper Moon workshop covers turning a script into a storyboard. Search the knowledge base for **分镜** (storyboard), open the session notes, and follow the link to **纸鸢**, the contributor who shared the technique. With a model configured, ask **“谁能帮忙做 AI 短剧分镜？”** (“Who can help storyboard an AI short?”). Open a cited source to check the answer, then post a collaboration request in the community.

![Workshop notes, links to contributors and the knowledge graph](docs/workshop.png)

## The integrated knowledge base

| Step | How it works |
| --- | --- |
| Collect | Store events, people, concepts and transcripts in Markdown. Connect pages with `[[wiki links]]`. Administrators can upload text, review AI-generated drafts, edit and publish them while retaining source material and revision history. |
| Explore | Zhihe integrates the Quartz reading interface, backlinks and graph with a FastAPI backend. The server builds the directory, search index and document view for the signed-in user. |
| Ask | The app retrieves permitted sources and visible member profiles, then supplies context to the model and returns citations. Administrators can grant separate permissions to read documents, use them for AI and export them. |
| Collaborate | Members publish requests, apply to help and exchange contact details through a consent and review process. Organizers also get announcements, event check-in and activity reports. |

You can browse the [fictional example vault](examples/README.md) on GitHub. A running instance stores its own Markdown in `vault/` and its accounts, sessions, permissions and requests in SQLite. The separate life handbook tool has [its own attribution and license](data/life-book/ATTRIBUTION.md).

## Quick start

With Python 3.13 installed:

```sh
git clone https://github.com/DXF1024/zhihe.git
cd zhihe
python -m venv .venv
```

Activate the environment with `.\.venv\Scripts\Activate.ps1` in Windows PowerShell or `source .venv/bin/activate` on macOS/Linux. Then run:

```sh
python -m pip install -r requirements.txt
python start.py
```

On first launch, choose an administrator password at the prompt. The launcher copies the fictional vault and imports its member profiles. Visit **http://127.0.0.1:3200/** and sign in as `admin` using that password. Use `python start.py --empty` on first launch for an empty instance. An existing vault is preserved.

**Try the member experience.** From the admin console, open 权限与安全 (Permissions and security) and issue a single-use invitation. Register in a private browser window, then use the admin account to grant the member access to selected example documents.

**Enable AI.** Copy `server/.env.example` to `server/.env`. Set your own `DEEPSEEK_API_KEY`, choose the provider endpoint and model with `DEEPSEEK_BASE_URL` and `DEEPSEEK_MODEL`, and restart. The configured provider receives questions and selected context. Reading, search, member profiles and collaboration requests work without a provider key. Prebuilt browser assets are included. To change them or rebuild the site after publishing, see [running and building Zhihe](docs/operations.md).

## License

Original Zhihe code, documentation and fictional examples are licensed under the [MIT License](LICENSE). Quartz, the life handbook, fonts and bundled dependencies retain their respective licenses. See [third-party notices](THIRD_PARTY.md).
