import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SLOT_COUNT = 5;
const FREE = "СВОБОДЕН";
const BUSY = "ЗАНЯТ";
const EMPTY = "-";
const RULE_DIRECTORIES = [".agents", ".claude", ".codex", "farmstead/RULES"];
const ENV_FILES = ["backend/.env", "admin/.env", "web-client/.env"];

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
// Команды можно вызвать и из слота: мастер всегда определяется по общему .git.
const master = path.dirname(
    git(
        scriptDirectory,
        "rev-parse",
        "--path-format=absolute",
        "--git-common-dir",
    ),
);
const slotsRoot = path.join(
    path.dirname(master),
    `${path.basename(master)}-slots`,
);
const excludesFile = path.join(slotsRoot, "git-exclude");
const lockDirectory = path.join(slotsRoot, ".lock");

function git(cwd, ...args) {
    return execFileSync("git", ["-C", cwd, ...args], {
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
    }).trim();
}

const slotPath = (slot) => path.join(slotsRoot, `slot-${slot}`);
const statusPath = (slot) => path.join(slotsRoot, `slot-${slot}.md`);
const slots = Array.from({ length: SLOT_COUNT }, (_, index) => index + 1);

function writeStatus(slot, status) {
    const text = `# Слот ${slot}

Статус: ${status.state}
Задача: ${status.task ?? EMPTY}
Описание: ${status.title ?? EMPTY}
Ветка: ${status.branch ?? EMPTY}
Сессия: ${status.session ?? EMPTY}
Занят с: ${status.since ?? EMPTY}
`;
    const temporary = `${statusPath(slot)}.tmp`;
    fs.writeFileSync(temporary, text);
    fs.renameSync(temporary, statusPath(slot));
}

function readStatus(slot) {
    const text = fs.readFileSync(statusPath(slot), "utf8");
    const field = (name) => {
        const match = text.match(new RegExp(`^${name}: (.+)$`, "m"));
        if (!match) {
            throw new Error(`Нет поля "${name}" в ${statusPath(slot)}`);
        }
        return match[1].trim();
    };
    const state = field("Статус");
    if (state !== FREE && state !== BUSY) {
        throw new Error(`Неизвестный статус в ${statusPath(slot)}: ${state}`);
    }
    return {
        state,
        task: field("Задача"),
        title: field("Описание"),
        branch: field("Ветка"),
        session: field("Сессия"),
        since: field("Занят с"),
    };
}

function withLock(action) {
    try {
        fs.mkdirSync(lockDirectory);
    } catch (error) {
        if (error.code !== "EEXIST") throw error;
        throw new Error(
            `Слоты меняет другой процесс. Повторите команду; если блокировка осталась после сбоя, удалите пустой каталог ${lockDirectory}`,
        );
    }
    try {
        return action();
    } finally {
        fs.rmdirSync(lockDirectory);
    }
}

function rulePaths() {
    for (const directory of RULE_DIRECTORIES) {
        if (!fs.existsSync(path.join(master, directory))) {
            throw new Error(
                `В мастере нет каталога правил ${directory}: проверьте текущую ветку мастера`,
            );
        }
    }
    const agentFiles = git(
        master,
        "ls-files",
        "--cached",
        "--others",
        "--exclude-standard",
        "--",
        "AGENTS.md",
        "**/AGENTS.md",
    )
        .split("\n")
        .filter((file) => fs.existsSync(path.join(master, file)));
    return [...RULE_DIRECTORIES, ...agentFiles];
}

function assertSymlinksAllowed() {
    const probe = path.join(slotsRoot, ".symlink-probe");
    try {
        fs.symlinkSync(path.join(master, "AGENTS.md"), probe, "file");
    } catch (error) {
        throw new Error(
            "Windows не разрешает создать симлинк. Включите «Режим разработчика» в параметрах Windows.",
            { cause: error },
        );
    }
    fs.unlinkSync(probe);
}

function ensureLink(slot, relativePath) {
    const target = path.join(master, relativePath);
    const link = path.join(slotPath(slot), relativePath);
    const existing = fs.lstatSync(link, { throwIfNoEntry: false });
    if (existing) {
        if (
            existing.isSymbolicLink() &&
            path.resolve(path.dirname(link), fs.readlinkSync(link)) === target
        ) {
            return;
        }
        throw new Error(`Вместо ссылки на мастер в слоте лежит ${link}`);
    }
    fs.mkdirSync(path.dirname(link), { recursive: true });
    const type = fs.statSync(target).isDirectory() ? "dir" : "file";
    fs.symlinkSync(target, link, type);
}

function ensureLinks(slot) {
    const rules = rulePaths();
    const envFiles = ENV_FILES.filter((file) =>
        fs.existsSync(path.join(master, file)),
    );
    const linked = [...rules, ...envFiles];
    fs.writeFileSync(excludesFile, linked.map((file) => `/${file}\n`).join(""));
    linked.forEach((file) => ensureLink(slot, file));
}

function ensureDependencies(slot) {
    const directory = slotPath(slot);
    const hash = createHash("sha256")
        .update(fs.readFileSync(path.join(directory, "package-lock.json")))
        .digest("hex");
    const stamp = path.join(directory, "node_modules", ".slot-lock-hash");
    if (fs.existsSync(stamp) && fs.readFileSync(stamp, "utf8") === hash) {
        return;
    }
    console.log(`Слот ${slot}: установка зависимостей`);
    const wasClean = git(directory, "status", "--porcelain") === "";
    const result = spawnSync("npm ci --no-audit --no-fund", {
        cwd: directory,
        shell: true,
        stdio: "inherit",
    });
    if (result.error) throw result.error;
    if (result.status !== 0) {
        throw new Error(
            `npm ci завершился с кодом ${result.status} в ${directory}`,
        );
    }
    // npm переводит CRLF в LF у bin-файлов; add обновляет индекс, если содержимое не изменилось.
    if (wasClean) git(directory, "add", "--update");
    fs.writeFileSync(stamp, hash);
}

function createWorktree(slot) {
    const directory = slotPath(slot);
    git(master, "worktree", "add", "--no-checkout", "--detach", directory);
    git(
        master,
        "worktree",
        "lock",
        "--reason",
        "Постоянный слот агентов",
        directory,
    );
    git(
        directory,
        "config",
        "--worktree",
        "sparse.expectFilesOutsideOfPatterns",
        "true",
    );
    git(directory, "config", "--worktree", "core.excludesFile", excludesFile);
    git(
        directory,
        "sparse-checkout",
        "set",
        "--no-cone",
        "/*",
        "!AGENTS.md",
        ...RULE_DIRECTORIES.map((rules) => `!/${rules}/`),
    );
    git(directory, "checkout", "--detach");
}

function init() {
    fs.mkdirSync(slotsRoot, { recursive: true });
    assertSymlinksAllowed();
    rulePaths();
    git(master, "config", "extensions.worktreeConfig", "true");
    for (const slot of slots) {
        if (!fs.existsSync(slotPath(slot))) createWorktree(slot);
        ensureLinks(slot);
        ensureDependencies(slot);
        if (!fs.existsSync(statusPath(slot))) {
            writeStatus(slot, { state: FREE });
        }
    }
    showStatus();
}

function showStatus() {
    for (const slot of slots) {
        const status = readStatus(slot);
        const details =
            status.state === BUSY
                ? ` | ${status.task} | ${status.title} | ${status.branch} | ${status.session} | с ${status.since}`
                : "";
        console.log(`Слот ${slot}: ${status.state}${details}`);
    }
}

function claimSlot(claim) {
    return withLock(() => {
        const statuses = slots.map((slot) => ({ slot, ...readStatus(slot) }));
        const sameTask = statuses.find(
            ({ state, task }) => state === BUSY && task === claim.task,
        );
        if (sameTask) {
            throw new Error(
                `${claim.task} уже в работе: слот ${sameTask.slot}, сессия ${sameTask.session}`,
            );
        }
        for (const { slot, state } of statuses) {
            if (state !== FREE) continue;
            if (git(slotPath(slot), "status", "--porcelain")) {
                console.warn(
                    `Слот ${slot} пропущен: свободен, но содержит незакоммиченные изменения`,
                );
                continue;
            }
            writeStatus(slot, { state: BUSY, ...claim });
            return slot;
        }
        throw new Error("Нет доступных слотов");
    });
}

function branchExists(branch) {
    return git(master, "branch", "--list", branch) !== "";
}

function reserve(task, slug, title, sessionArgument) {
    const claudeSession = process.env.CLAUDE_CODE_SESSION_ID;
    const session =
        sessionArgument ?? (claudeSession && `Claude Code ${claudeSession}`);
    if (!/^[A-Z]+-\d+$/.test(task ?? "") || !/^[a-z0-9-]+$/.test(slug ?? "")) {
        throw new Error(
            'Формат: npm run slot:reserve WOH-0013 short-name "Краткое описание" "Агент и сессия"',
        );
    }
    for (const value of [title, session]) {
        if (!value?.trim() || /[\r\n]/.test(value)) {
            throw new Error("Описание и сессия: непустые, в одну строку");
        }
    }
    const branch = `task/${task.toLowerCase()}-${slug}`;
    const base = git(master, "symbolic-ref", "--short", "HEAD");
    const since = new Date().toLocaleString("sv-SE").slice(0, 16);
    const slot = claimSlot({ task, title, branch, session, since });
    const directory = slotPath(slot);
    try {
        if (branchExists(branch)) {
            git(directory, "switch", branch);
        } else {
            git(directory, "switch", "--no-track", "-c", branch, base);
        }
        ensureLinks(slot);
        ensureDependencies(slot);
    } catch (error) {
        git(directory, "switch", "--detach");
        writeStatus(slot, { state: FREE });
        throw error;
    }
    console.log(`Слот ${slot}: ${directory}\nВетка: ${branch}`);
}

function release(slotArgument) {
    const slot = Number(slotArgument);
    if (!slots.includes(slot)) {
        throw new Error(`Формат: npm run slot:release <1-${SLOT_COUNT}>`);
    }
    withLock(() => {
        const directory = slotPath(slot);
        const status = readStatus(slot);
        if (status.state === FREE) throw new Error(`Слот ${slot} уже свободен`);
        const branch = git(directory, "branch", "--show-current");
        if (branch !== status.branch) {
            throw new Error(
                `В слоте ветка "${branch}", а в статусе "${status.branch}"`,
            );
        }
        if (git(directory, "status", "--porcelain")) {
            throw new Error(`В слоте ${slot} есть незакоммиченные изменения`);
        }
        const remoteBranch = git(
            directory,
            "ls-remote",
            "origin",
            `refs/heads/${branch}`,
        ).split("\t")[0];
        if (remoteBranch !== git(directory, "rev-parse", "HEAD")) {
            throw new Error(`Ветка ${branch} не запушена полностью в origin`);
        }
        git(directory, "switch", "--detach");
        writeStatus(slot, { state: FREE });
    });
    console.log(`Слот ${slot}: ${FREE}`);
}

const commands = { init, status: showStatus, reserve, release };
const [command, ...parameters] = process.argv.slice(2);
try {
    if (!Object.hasOwn(commands, command ?? "")) {
        throw new Error(`Команды: ${Object.keys(commands).join(", ")}`);
    }
    commands[command](...parameters);
} catch (error) {
    console.error(error.message);
    if (error.cause) console.error(error.cause.message);
    process.exitCode = 1;
}
