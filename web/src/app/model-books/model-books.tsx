"use client";

import { createBrowserClient } from "@supabase/ssr";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";

type Folder = { id: string; name: string; parent_id: string | null };
type Chart = {
  id: string;
  title: string;
  notes: string;
  tags: string[];
  folder_id: string;
  image_path: string;
  created_at: string;
};
type Draft = {
  title: string;
  notes: string;
  tags: string;
  folder: string;
  file?: File;
  id?: string;
};
const extensions: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};
const bucket = "model-books";
const pageSize = 12;

function folderPaths(folders: Folder[]) {
  const index = new Map(folders.map((folder) => [folder.id, folder]));
  return folders
    .map((folder) => {
      const names = [folder.name];
      const seen = new Set([folder.id]);
      let parent = folder.parent_id;
      while (parent && !seen.has(parent)) {
        seen.add(parent);
        const item = index.get(parent);
        if (!item) break;
        names.unshift(item.name);
        parent = item.parent_id;
      }
      return { ...folder, path: names.join(" / ") };
    })
    .sort((a, b) => a.path.localeCompare(b.path, "de"));
}

function FolderTree({
  folders,
  parent = null,
  selected,
  choose,
}: {
  folders: Folder[];
  parent?: string | null;
  selected: string;
  choose: (value: string) => void;
}) {
  return (
    <ul className="mb-tree">
      {folders
        .filter((row) => row.parent_id === parent)
        .map((folder) => {
          const children = folders.some((row) => row.parent_id === folder.id);
          const button = (
            <button
              type="button"
              aria-pressed={selected === folder.id}
              onClick={() => choose(folder.id)}
            >
              {folder.name}
            </button>
          );
          return (
            <li key={folder.id}>
              {children ? (
                <details open>
                  <summary>{button}</summary>
                  <FolderTree
                    folders={folders}
                    parent={folder.id}
                    selected={selected}
                    choose={choose}
                  />
                </details>
              ) : (
                button
              )}
            </li>
          );
        })}
    </ul>
  );
}

function Screenshot({ src, alt }: { src: string; alt: string }) {
  // Private signed URLs can vary by deployment. Render the original chart.
  /* eslint-disable @next/next/no-img-element */
  return <img src={src} alt={alt} loading="lazy" decoding="async" />;
  /* eslint-enable @next/next/no-img-element */
}

export function ModelBooks() {
  const [db] = useState(() =>
    createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    ),
  );
  const [folders, setFolders] = useState<Folder[]>([]);
  const [charts, setCharts] = useState<Chart[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [folder, setFolder] = useState("");
  const [tag, setTag] = useState("");
  const [page, setPage] = useState(0);
  const [hasNext, setHasNext] = useState(false);
  const [revision, refresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [preview, setPreview] = useState("");
  const [folderForm, setFolderForm] = useState<{
    parent: string;
    name: string;
    id?: string;
  } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const paths = folderPaths(folders);
  const current = paths.find((path) => path.id === folder);

  useEffect(() => {
    let active = true;
    async function readFolders() {
      const result = await db
        .from("model_book_folders")
        .select("id,name,parent_id")
        .order("name");
      if (!active) return;
      if (result.error)
        setMessage("Die Modellbücher konnten nicht geladen werden.");
      else setFolders(result.data);
    }
    void readFolders();
    return () => {
      active = false;
    };
  }, [db, revision]);

  useEffect(() => {
    let active = true;
    async function readCharts() {
      setLoading(true);
      let query = db
        .from("model_book_charts")
        .select("*")
        .order("created_at", { ascending: false })
        .order("id")
        .range(page * pageSize, (page + 1) * pageSize);
      if (folder) query = query.eq("folder_id", folder);
      if (tag) query = query.contains("tags", [tag]);
      const result = await query;
      if (!active) return;
      if (result.error) {
        setCharts([]);
        setHasNext(false);
        setLoading(false);
        setMessage("Die Screenshots konnten nicht geladen werden.");
        return;
      }
      const visible: Chart[] = result.data.slice(0, pageSize);
      const images = visible.length
        ? await db.storage.from(bucket).createSignedUrls(
            visible.map((row) => row.image_path),
            3600,
          )
        : { data: [], error: null };
      if (!active) return;
      if (images.error) setMessage("Die Bilder konnten nicht geöffnet werden.");
      setUrls(
        Object.fromEntries(
          (images.data ?? []).flatMap((row) =>
            row.path && row.signedUrl ? [[row.path, row.signedUrl]] : [],
          ),
        ),
      );
      setCharts(visible);
      setHasNext(result.data.length > pageSize);
      setLoading(false);
    }
    void readCharts();
    return () => {
      active = false;
    };
  }, [db, folder, tag, page, revision]);

  const receive = useCallback(
    (file: File) => {
      if (busy) return;
      if (draft) {
        setMessage("Speichere oder verwirf zuerst den geöffneten Entwurf.");
        return;
      }
      if (!extensions[file.type] || !file.size || file.size > 10485760) {
        setMessage(
          "Bitte ein Bild in PNG, JPEG oder WebP mit höchstens 10 MB einfügen.",
        );
        return;
      }
      setMessage("");
      setPreview(URL.createObjectURL(file));
      setDraft({ file, title: "", notes: "", tags: "", folder });
    },
    [busy, draft, folder],
  );

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const image = Array.from(event.clipboardData?.items ?? []).find((item) =>
        item.type.startsWith("image/"),
      );
      if (!image) return;
      const file = image.getAsFile();
      if (!file) return;
      event.preventDefault();
      receive(file);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [receive]);

  useEffect(() => {
    if (preview) return () => URL.revokeObjectURL(preview);
  }, [preview]);

  const editing = Boolean(draft);
  useEffect(() => {
    if (editing) titleInput.current?.focus();
  }, [editing]);

  function choose(id: string) {
    setFolder(id);
    setPage(0);
  }

  async function saveFolder(event: FormEvent) {
    event.preventDefault();
    if (!folderForm?.name.trim() || busy) return;
    setBusy(true);
    setMessage("");
    try {
      const name = folderForm.name.trim();
      const result = folderForm.id
        ? await db
            .from("model_book_folders")
            .update({ name })
            .eq("id", folderForm.id)
            .select("id")
            .single()
        : await db
            .from("model_book_folders")
            .insert({ name, parent_id: folderForm.parent || null })
            .select("id")
            .single();
      if (result.error)
        throw Error(
          result.error.code === "23505"
            ? "Diesen Ordnernamen gibt es hier schon."
            : "Der Ordner konnte nicht gespeichert werden.",
        );
      if (draft && !draft.folder)
        setDraft({ ...draft, folder: result.data.id });
      choose(result.data.id);
      setFolderForm(null);
      refresh((value) => value + 1);
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Speichern fehlgeschlagen.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function saveChart(event: FormEvent) {
    event.preventDefault();
    if (!draft?.folder || !draft.title.trim() || busy) return;
    const tags = [
      ...new Set(
        draft.tags
          .split(",")
          .map((value) => value.trim().toLocaleLowerCase("de"))
          .filter(Boolean),
      ),
    ];
    if (tags.length > 20 || tags.some((value) => value.length > 40)) {
      setMessage(
        "Pro Screenshot sind bis zu 20 Tags mit je 40 Zeichen möglich.",
      );
      return;
    }
    setBusy(true);
    setMessage("");
    let uploadedPath: string | undefined;
    try {
      const record = {
        title: draft.title.trim(),
        notes: draft.notes.trim(),
        tags,
        folder_id: draft.folder,
      };
      if (draft.id) {
        const result = await db
          .from("model_book_charts")
          .update(record)
          .eq("id", draft.id)
          .select("id")
          .single();
        if (result.error)
          throw Error("Die Änderungen konnten nicht gespeichert werden.");
      } else if (draft.file) {
        const {
          data: { user },
        } = await db.auth.getUser();
        if (!user) throw Error("Bitte melde dich erneut im Journal an.");
        const id = crypto.randomUUID();
        const path = `${user.id}/${id}.${extensions[draft.file.type]}`;
        const image = await db.storage.from(bucket).upload(path, draft.file);
        if (image.error)
          throw Error("Der Screenshot konnte nicht hochgeladen werden.");
        uploadedPath = path;
        const result = await db
          .from("model_book_charts")
          .insert({ ...record, id, image_path: path });
        if (result.error)
          throw Error("Der Eintrag konnte nicht gespeichert werden.");
        uploadedPath = undefined;
      }
      choose(draft.folder);
      setTag("");
      setDraft(null);
      setPreview("");
      refresh((value) => value + 1);
      setMessage("Screenshot gespeichert.");
    } catch (error) {
      if (uploadedPath) await db.storage.from(bucket).remove([uploadedPath]);
      setMessage(
        error instanceof Error ? error.message : "Speichern fehlgeschlagen.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mb-page">
      <header className="mb-header">
        <div>
          <h1>Model Books</h1>
          <p>Deine Sammlung für Setups und Chartbeispiele.</p>
        </div>
        <button
          type="button"
          className="mb-primary"
          disabled={busy}
          onClick={() => fileInput.current?.click()}
        >
          Screenshot hinzufügen
        </button>
        <input
          ref={fileInput}
          hidden
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) receive(file);
            event.target.value = "";
          }}
        />
      </header>
      <div className="mb-layout">
        <aside aria-label="Ordner">
          <div className="mb-toolbar">
            <h2>Ordner</h2>
            <button
              type="button"
              disabled={busy}
              onClick={() => setFolderForm({ parent: "", name: "" })}
            >
              + Neu
            </button>
          </div>
          <button
            type="button"
            aria-pressed={!folder}
            onClick={() => choose("")}
          >
            Alle Screenshots
          </button>
          <FolderTree folders={folders} selected={folder} choose={choose} />
          {current && (
            <div className="mb-folder-actions">
              <button
                type="button"
                disabled={busy}
                onClick={() => setFolderForm({ parent: folder, name: "" })}
              >
                + Unterordner
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  setFolderForm({
                    id: current.id,
                    parent: current.parent_id ?? "",
                    name: current.name,
                  })
                }
              >
                Umbenennen
              </button>
            </div>
          )}
          {folderForm && (
            <form
              className="mb-form"
              onSubmit={(event) => void saveFolder(event)}
            >
              <label>
                {folderForm.id ? "Neuer Ordnername" : "Ordnername"}
                <input
                  required
                  maxLength={80}
                  value={folderForm.name}
                  onChange={(event) =>
                    setFolderForm({ ...folderForm, name: event.target.value })
                  }
                />
              </label>
              {!folderForm.id && (
                <label>
                  Übergeordneter Ordner
                  <select
                    value={folderForm.parent}
                    onChange={(event) =>
                      setFolderForm({
                        ...folderForm,
                        parent: event.target.value,
                      })
                    }
                  >
                    <option value="">Hauptebene</option>
                    {paths.map((path) => (
                      <option key={path.id} value={path.id}>
                        {path.path}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="mb-toolbar">
                <button type="submit" className="mb-primary" disabled={busy}>
                  Ordner speichern
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setFolderForm(null)}
                >
                  Abbrechen
                </button>
              </div>
            </form>
          )}
        </aside>
        <div className="mb-content">
          <div className="mb-toolbar mb-controls">
            <h2>{current?.path ?? "Alle Screenshots"}</h2>
            <label>
              Tag filtern{" "}
              <input
                placeholder="z. B. breakout"
                value={tag}
                onChange={(event) => {
                  setTag(event.target.value.toLocaleLowerCase("de"));
                  setPage(0);
                }}
              />
            </label>
          </div>
          {message && (
            <p className="mb-message" role="status">
              {message}
            </p>
          )}
          <div
            className="mb-paste"
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              const file = event.dataTransfer.files[0];
              if (file) receive(file);
            }}
          >
            TradingView-Screenshot kopieren und hier mit <kbd>Strg</kbd> +{" "}
            <kbd>V</kbd> einfügen.
          </div>
          {draft && (
            <form
              className="mb-form mb-card"
              onSubmit={(event) => void saveChart(event)}
            >
              <h3>{draft.id ? "Eintrag bearbeiten" : "Neuer Screenshot"}</h3>
              {!draft.id && preview && (
                <Screenshot
                  src={preview}
                  alt="Vorschau des eingefügten Screenshots"
                />
              )}
              <label>
                Titel
                <input
                ref={titleInput}
                required
                maxLength={120}
                  placeholder="z. B. ALM · Daily"
                  value={draft.title}
                  onChange={(event) =>
                    setDraft({ ...draft, title: event.target.value })
                  }
                />
              </label>
              <label>
                Ordner
                <select
                  required
                  value={draft.folder}
                  onChange={(event) =>
                    setDraft({ ...draft, folder: event.target.value })
                  }
                >
                  <option value="">Ordner wählen</option>
                  {paths.map((path) => (
                    <option key={path.id} value={path.id}>
                      {path.path}
                    </option>
                  ))}
                </select>
              </label>
              {folders.length === 0 && (
                <p>Lege einen Ordner an, um den Screenshot zu speichern.</p>
              )}
              <label>
                Tags
                <input
                  placeholder="breakout, ema10 pullback"
                  value={draft.tags}
                  onChange={(event) =>
                    setDraft({ ...draft, tags: event.target.value })
                  }
                />
              </label>
              <label>
                Notiz
                <textarea
                  maxLength={4000}
                  rows={3}
                  value={draft.notes}
                  onChange={(event) =>
                    setDraft({ ...draft, notes: event.target.value })
                  }
                />
              </label>
              <div className="mb-toolbar">
                <button
                  type="submit"
                  className="mb-primary"
                  disabled={busy || !draft.folder}
                >
                  {busy ? "Speichert …" : "Screenshot speichern"}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setDraft(null);
                    setPreview("");
                  }}
                >
                  Abbrechen
                </button>
              </div>
            </form>
          )}
          {loading && <p role="status">Screenshots werden geladen …</p>}
          {!loading && !charts.length && (
            <p>
              {tag
                ? "Keine Screenshots mit diesem Tag."
                : "Hier sind noch keine Screenshots gespeichert."}
            </p>
          )}
          {charts.map((chart) => (
            <article key={chart.id} className="mb-card">
              <header className="mb-toolbar">
                <div>
                  <h3>{chart.title}</h3>
                  <small>
                    {paths.find((path) => path.id === chart.folder_id)?.path}
                  </small>
                </div>
                <button
                  type="button"
                  disabled={busy || !!draft}
                  onClick={() =>
                    setDraft({
                      id: chart.id,
                      title: chart.title,
                      notes: chart.notes,
                      tags: chart.tags.join(", "),
                      folder: chart.folder_id,
                    })
                  }
                >
                  Bearbeiten
                </button>
              </header>
              {chart.tags.length > 0 && (
                <div className="mb-tags">
                  {chart.tags.map((label) => (
                    <button
                      key={label}
                      type="button"
                      aria-pressed={tag === label}
                      onClick={() => {
                        setTag(tag === label ? "" : label);
                        setPage(0);
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
              {chart.notes && <p className="mb-note">{chart.notes}</p>}
              {urls[chart.image_path] ? (
                <a
                  href={urls[chart.image_path]}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${chart.title} in voller Größe öffnen`}
                >
                  <Screenshot src={urls[chart.image_path]} alt={chart.title} />
                </a>
              ) : (
                <p>Bild momentan nicht verfügbar.</p>
              )}
            </article>
          ))}
          {(page > 0 || hasNext) && (
            <div className="mb-toolbar">
              <button
                type="button"
                disabled={!page || loading}
                onClick={() => setPage((value) => value - 1)}
              >
                Zurück
              </button>
              <button
                type="button"
                disabled={!hasNext || loading}
                onClick={() => setPage((value) => value + 1)}
              >
                Weitere Screenshots
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
