import { siteConfig } from "@/lib/config";
import { skillCategories } from "@/lib/constants";
import { profileData } from "@/data/profile";
import { experiencesData } from "@/data/experience";
import { papersData } from "@/data/papers";
import { booksData } from "@/data/books";
import { hobbyData } from "@/data/hobbies";
import type { DirNode, FSNode } from "./types";

const file = (content: string): FSNode => ({ type: "file", content });
const dir = (children: Record<string, FSNode> = {}): DirNode => ({
  type: "dir",
  children,
});

export function slugify(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function buildReadme() {
  return `# Adarsh Anand — Terminal Portfolio

Welcome to my interactive terminal. This is a sandboxed, local shell that
emulates zsh over a virtual filesystem. Nothing here touches your machine.

Try these:
  help                 list every command
  ls -la               inspect this home directory
  cat about.md         who I am
  cd projects && ls    explore projects
  neofetch             system info
  theme dark           switch the site theme
  sudo cat .root_flag  prove you are worthy
  history | tail -5    shell history with pipes

Tips:
  Tab                  complete commands and paths
  Ctrl+R               reverse-search history
  Up / Down            browse history
  Ctrl+C               cancel the current line
  Ctrl+L               clear the screen
  Ctrl+A / Ctrl+E      jump to start / end of line
  Ctrl+U / Ctrl+K / Ctrl+W  kill line / word
  Cmd/Ctrl + + / - / 0 resize terminal font
  ?                    keyboard shortcuts overlay
`;
}

function buildAbout() {
  const p = profileData;
  return `# ${p.name}

${p.bio.short}

${p.bio.paragraphs.join("\n\n")}

- Role: ${siteConfig.whoami.role}
- Expertise: ${siteConfig.whoami.expertise}
- Education: ${p.education.degree}, ${p.education.university} (${p.education.years}), GPA ${p.education.grade}
- Location: ${p.location}
- Pronouns: ${p.pronouns}
`;
}

function buildContact() {
  return `Email:    ${siteConfig.contact.email}
LinkedIn: https://${siteConfig.contact.linkedin}
GitHub:   https://${siteConfig.contact.github}
Website:  ${siteConfig.url}
`;
}

function buildResume() {
  const rows = experiencesData.map((exp) => {
    const header = `## ${exp.role} — ${exp.company} (${exp.duration})`;
    const meta = `${exp.location}${exp.description ? ` · ${exp.description}` : ""}`;
    const bullets = exp.highlights.map((h) => `- ${h}`).join("\n");
    return `${header}\n${meta}\n${bullets}`;
  });
  const education = `## Education\n${profileData.education.degree}, ${profileData.education.university} (${profileData.education.years}) — GPA ${profileData.education.grade}`;
  return `# ${profileData.name} — Resume\n\n${[...rows, education].join("\n\n")}\n`;
}

function buildSkills() {
  return Object.entries(skillCategories)
    .map(([category, skills]) => `${category}:\n  ${skills.join(", ")}`)
    .join("\n\n");
}

function buildProjects() {
  return `# Projects

Portfolio projects are fetched live from GitHub:
  https://github.com/${siteConfig.author.github}

Inside this virtual filesystem:
  portfolio.md   the site you are looking at
  terminal.md    this shell's feature notes
`;
}

function buildPortfolioProject() {
  return `# Portfolio Website

Personal portfolio built with Next.js 16, React 19, TypeScript and Tailwind CSS 4.
Content lives in typed data modules; the terminal is a standalone client-side shell.

Highlights:
- Static export, GitHub Pages friendly
- Command palette (Cmd/Ctrl+K), keyboard shortcut guide (?), and responsive mobile dock
- Interactive virtual shell with pipes, redirects, history, completion and resizable UI
- Theme switching, music player, collections, and reduced-motion friendly animations
`;
}

function buildTerminalProject() {
  return `# Virtual Shell Notes

- Parser: quotes, escapes, variables, globs, pipelines, &&, ||, ;, and redirects (>, >>, <, 2>, 2>&1)
- Filesystem: in-memory VFS with path resolution, copy/move/remove, find and glob
- Built-ins: navigation, text filters, profile, themes, todos, aliases, env and CTF commands
- UX: persistent history, reverse search, completion, macOS-style window controls, font sizing
`;
}

function buildPapers() {
  const files: Record<string, FSNode> = {
    "README.md": file(
      "# Papers\n\n" +
        papersData.map((p) => `- ${p.title} — ${p.url}`).join("\n") +
        "\n",
    ),
  };
  for (const paper of papersData) {
    files[`${slugify(paper.title)}.md`] = file(
      `# ${paper.title}\n\nURL: ${paper.url}\n`,
    );
  }
  return files;
}

function buildBooks() {
  const list = booksData
    .map((book) => {
      const tags = book.tags?.length ? ` [${book.tags.join(", ")}]` : "";
      const rec = book.recommended ? " ★" : "";
      return `- ${book.title} — ${book.author}${rec}${tags}`;
    })
    .join("\n");
  return {
    "README.md": file(
      "# Books\n\nFull interactive shelf: /books\n\n" + list + "\n",
    ),
  };
}

function buildHobbies() {
  const list = hobbyData.map((h) => `- ${h.name}: ${h.description}`).join("\n");
  return {
    "README.md": file("# Hobbies\n\n" + list + "\n"),
  };
}

export interface SeedResult {
  root: DirNode;
  home: string;
  env: Record<string, string>;
  aliases: Record<string, string>;
}

export function createSeed(): SeedResult {
  const home = "/home/adarsh";
  const secret =
    "WW91IGZvdW5kIHRoZSBoaWRkZW4gdGV4dCBmaWxlISBZb3UgYXJlIHBlcnNpc3RlbnQu";
  const hint =
    "VGhlIHBhc3N3b3JkIHlvdSBzZWVrIGlzIHRoZSBuYW1lIG9mIHRoaXMgYXNzaXN0YW50OiAiQU5USUdSQVZJVFki";
  const flag = "RkxBR3tZMFVfNFIzX1RIM19NNVNUMVJfMEZfVEgzXzNORFBPMU5UfQ==";

  const homeDir = dir({
    "README.md": file(buildReadme()),
    "about.md": file(buildAbout()),
    "contact.txt": file(buildContact()),
    "resume.md": file(buildResume()),
    "skills.txt": file(buildSkills()),
    projects: dir({
      "README.md": file(buildProjects()),
      "portfolio.md": file(buildPortfolioProject()),
      "terminal.md": file(buildTerminalProject()),
    }),
    blog: dir({
      "README.md": file(
        "# Blog / Articles\n\nRead online: /articles\nRSS feed: /rss.xml\n",
      ),
    }),
    papers: dir(buildPapers()),
    books: dir(buildBooks()),
    anime: dir({
      "README.md": file(
        "# Anime\n\nBrowse the watchlist online: /anime\nRun `anime` in this shell for stats.\n",
      ),
    }),
    hobbies: dir(buildHobbies()),
    config: dir({
      "theme.json": file(
        JSON.stringify(
          { theme: "system", prompt: "adarsh", font: "JetBrains Mono" },
          null,
          2,
        ) + "\n",
      ),
      zshrc: file(
        [
          "# ~/.zshrc (virtual)",
          "alias ll='ls -la'",
          "alias la='ls -a'",
          "alias cls='clear'",
          "alias ..='cd ..'",
          "alias ...='cd ../..'",
          "alias gs='git status'",
          "alias g='github'",
          "export EDITOR=vim",
          "export PAGER=less",
          "export LANG=en_US.UTF-8",
        ].join("\n") + "\n",
      ),
    }),
    ".secret.txt": file(secret),
    ".ctf_hint.txt": file(hint),
    ".root_flag": file(flag),
    ".zshrc": file(
      "# Virtual zshrc\n# Try: cat ~/.zshrc\n# Edit with: echo 'export FOO=bar' >> ~/.zshrc\n",
    ),
  });

  const root = dir({
    home: dir({ adarsh: homeDir }),
    etc: dir({
      "os-release": file(
        [
          'NAME="AdarshOS"',
          'VERSION="1.0 (Virtual)"',
          "ID=adarshos",
          'PRETTY_NAME="AdarshOS 1.0 — sandboxed portfolio shell"',
          "HOME_URL=https://adarshanand.dev",
        ].join("\n") + "\n",
      ),
      hosts: file("127.0.0.1 localhost\n"),
    }),
    tmp: dir({}),
  });

  const env: Record<string, string> = {
    HOME: home,
    USER: "adarsh",
    LOGNAME: "adarsh",
    SHELL: "/bin/zsh",
    TERM: "xterm-256color",
    PWD: home,
    OLDPWD: home,
    HOSTNAME: "Adarshs-MacBook-Air.local",
    LANG: "en_US.UTF-8",
    PATH: "/usr/local/bin:/usr/bin:/bin",
    EDITOR: "vim",
    PAGER: "less",
  };

  const aliases: Record<string, string> = {
    ll: "ls -la",
    la: "ls -a",
    cls: "clear",
    "..": "cd ..",
    "...": "cd ../..",
    gs: "git status",
    g: "github",
  };

  return { root, home, env, aliases };
}
