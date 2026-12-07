"use client";

import { ChangeEvent, FormEvent, KeyboardEvent, useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

type Memory = { category: string; information: string };
type Message = { role: "user" | "assistant"; content: string };
type ProfileData = {
  education: string;
  interests: string[];
  hobbies: string[];
  memories: Memory[];
};
type State = {
  users: string[];
  profiles: Record<string, ProfileData>;
  profile: string | null;
  mode: string;
  personalities: Record<string, string>;
  memories: Memory[];
  histories: Record<string, Message[]>;
  history: Message[];
  configured: boolean;
};

const STORAGE_KEY = "persona-ai-browser-data-v1";

function historyKey(profile: string, mode: string) {
  return `${encodeURIComponent(profile)}:${mode}`;
}

function readableMarkdown(value: string) {
  return value
    .replace(/\\\r?\n/g, "\n")
    .replace(/\\([\\`*_{}\[\]()#+\-.!|<>])/g, "$1")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/&#x20;/gi, " ");
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.detail || "Something went wrong.");
  }
  return data as T;
}

function splitList(value: string) {
  return value.split(",").map((item) => item.trim()).filter(Boolean).slice(0, 30);
}

function recordValue(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && !!item.trim()).map((item) => item.trim()) : [];
}

function profileFromJson(value: unknown): ProfileData | null {
  const profile = recordValue(value);
  if (!profile) return null;
  const identity = recordValue(profile.identity) || {};
  const interestSection = recordValue(profile.interests);
  const professional = recordValue(profile.professional_profile) || {};
  const technical = recordValue(profile.technical_skills) || {};
  const interests = [...new Set([
    ...stringList(profile.interests),
    ...stringList(professional.interests),
    ...stringList(technical.specialization_interests),
    ...stringList(profile.business_interests),
  ].map((item) => item.slice(0, 100)))].slice(0, 30);
  const hobbies = (stringList(profile.hobbies).length ? stringList(profile.hobbies) : stringList(interestSection?.hobbies))
    .map((item) => item.slice(0, 100)).slice(0, 30);
  const memories: Memory[] = [];
  if (Array.isArray(profile.memories)) {
    for (const value of profile.memories) {
      const item = recordValue(value);
      if (item && typeof item.category === "string" && typeof item.information === "string" && item.category.trim() && item.information.trim()) {
        memories.push({ category: item.category.trim().slice(0, 100), information: item.information.trim().slice(0, 2000) });
      }
    }
  }
  const sections: Array<[string, unknown]> = [
    ["Identity", profile.identity],
    ...(interestSection ? [["Interests and preferences", profile.interests] as [string, unknown]] : []),
    ["Professional profile", profile.professional_profile],
    ["Technical skills", profile.technical_skills],
    ["Projects", profile.projects],
    ["Ambitions", profile.ambitions],
    ["Business interests", profile.business_interests],
    ["Learning preferences", profile.learning_preferences],
    ["Assistant instructions", profile.assistant_instructions],
  ];
  for (const [categoryName, section] of sections) {
    if (section === undefined || memories.length >= 100) continue;
    const serialized = JSON.stringify(section);
    if (!serialized) continue;
    const characters = Array.from(serialized);
    for (let offset = 0, part = 1; offset < characters.length && memories.length < 100; offset += 1800, part += 1) {
      const suffix = characters.length > 1800 ? ` (${part})` : "";
      memories.push({ category: `${categoryName}${suffix}`.slice(0, 100), information: characters.slice(offset, offset + 1800).join("") });
    }
  }
  const education = typeof profile.education === "string" ? profile.education : identity.education;
  return { education: typeof education === "string" ? education.slice(0, 1000) : "", interests, hobbies, memories: memories.slice(0, 100) };
}

function storedProfiles(value: unknown): Record<string, ProfileData> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const result = Object.create(null) as Record<string, ProfileData>;
  for (const [name, raw] of Object.entries(value)) {
    if (!name.trim() || !raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const profile = raw as Record<string, unknown>;
    const memories = Array.isArray(profile.memories)
      ? profile.memories.filter((item): item is Memory =>
          !!item && typeof item === "object" &&
          typeof (item as Memory).category === "string" &&
          typeof (item as Memory).information === "string")
      : [];
    result[name] = {
      education: typeof profile.education === "string" ? profile.education.slice(0, 1000) : "",
      interests: Array.isArray(profile.interests) ? profile.interests.filter((item): item is string => typeof item === "string").slice(0, 30) : [],
      hobbies: Array.isArray(profile.hobbies) ? profile.hobbies.filter((item): item is string => typeof item === "string").slice(0, 30) : [],
      memories: memories.slice(0, 100),
    };
  }
  return result;
}

function storedHistories(value: unknown): Record<string, Message[]> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const result: Record<string, Message[]> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (!Array.isArray(raw)) continue;
    result[key] = raw.filter((item): item is Message =>
      !!item && typeof item === "object" &&
      ((item as Message).role === "user" || (item as Message).role === "assistant") &&
      typeof (item as Message).content === "string").slice(-20);
  }
  return result;
}

export default function Home() {
  const [state, setState] = useState<State | null>(null);
  const [draft, setDraft] = useState("");
  const [category, setCategory] = useState("");
  const [information, setInformation] = useState("");
  const [profileName, setProfileName] = useState("");
  const [education, setEducation] = useState("");
  const [interests, setInterests] = useState("");
  const [hobbies, setHobbies] = useState("");
  const [importedMemories, setImportedMemories] = useState<Memory[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [panelOpen, setPanelOpen] = useState(false);
  const [profileFormOpen, setProfileFormOpen] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  async function initialize() {
    setError("");
    try {
      const remote = await request<{ personalities: Record<string, string>; configured: boolean }>("/api/state");
      let profiles: Record<string, ProfileData> = {};
      let histories: Record<string, Message[]> = {};
      let savedProfile: string | null = null;
      let savedMode = "assistant";
      try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved) as Record<string, unknown>;
          profiles = storedProfiles(parsed.profiles);
          histories = storedHistories(parsed.histories);
          savedProfile = typeof parsed.profile === "string" && Object.prototype.hasOwnProperty.call(profiles, parsed.profile) ? parsed.profile : null;
          savedMode = typeof parsed.mode === "string" && Object.prototype.hasOwnProperty.call(remote.personalities, parsed.mode) ? parsed.mode : "assistant";
        }
      } catch {
        localStorage.removeItem(STORAGE_KEY);
      }
      const selected = savedProfile || Object.keys(profiles)[0] || null;
      const key = selected ? historyKey(selected, savedMode) : "";
      setState({
        users: Object.keys(profiles), profiles, profile: selected, mode: savedMode,
        personalities: remote.personalities, memories: selected ? profiles[selected].memories : [],
        histories, history: key ? histories[key] || [] : [], configured: remote.configured,
      });
      setProfileFormOpen(!selected);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not start PersonaAI.");
    }
  }

  useEffect(() => { void initialize(); }, []);
  useEffect(() => {
    if (!state) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        profiles: state.profiles, profile: state.profile, mode: state.mode, histories: state.histories,
      }));
    } catch {
      setError("Browser storage is unavailable. Your profiles and chats may not persist after closing this tab.");
    }
  }, [state]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [state?.history, busy]);

  function changeProfile(name: string) {
    if (!state || !state.profiles[name]) return;
    const key = historyKey(name, state.mode);
    setState({ ...state, profile: name, memories: state.profiles[name].memories, history: state.histories[key] || [] });
    setError("");
  }

  function changeMode(mode: string) {
    if (!state || !state.personalities[mode]) return;
    const key = state.profile ? historyKey(state.profile, mode) : "";
    setState({ ...state, mode, history: key ? state.histories[key] || [] : [] });
    setError("");
  }

  function createProfile(event: FormEvent) {
    event.preventDefault();
    if (!state) return;
    const name = profileName.trim();
    if (!name) { setError("Enter a name for this profile."); return; }
    if (name.length > 80) { setError("Profile names must be 80 characters or fewer."); return; }
    if (state.users.some((user) => user.toLowerCase() === name.toLowerCase())) {
      setError("A profile with that name already exists."); return;
    }
    const interestList = splitList(interests);
    const hobbyList = splitList(hobbies);
    if ([...interestList, ...hobbyList].some((item) => item.length > 100)) {
      setError("Each interest and hobby must be 100 characters or fewer."); return;
    }
    const profile: ProfileData = { education: education.trim(), interests: interestList, hobbies: hobbyList, memories: importedMemories };
    setState({ ...state, users: [...state.users, name], profiles: { ...state.profiles, [name]: profile }, profile: name, memories: importedMemories, history: [] });
    setProfileName(""); setEducation(""); setInterests(""); setHobbies(""); setImportedMemories([]); setProfileFormOpen(false); setError("");
  }

  async function importProfileFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    setImportedMemories([]);
    if (file.size > 200_000) { setError("Profile JSON must be smaller than 200 KB."); return; }
    try {
      const root = recordValue(JSON.parse(await file.text()));
      if (!root) throw new Error("The file must contain a JSON object.");
      const existingUsers = recordValue(root.users);
      if (existingUsers && state) {
        const existingNames = new Set(state.users.map((name) => name.toLowerCase()));
        const imported: Array<[string, ProfileData]> = [];
        for (const [rawName, value] of Object.entries(existingUsers)) {
          const name = rawName.trim().slice(0, 80);
          const profile = profileFromJson(value);
          if (name && profile && !existingNames.has(name.toLowerCase())) {
            imported.push([name, profile]);
            existingNames.add(name.toLowerCase());
          }
        }
        if (!imported.length) throw new Error("This file has no new profiles to import.");
        const profiles = { ...state.profiles };
        for (const [name, profile] of imported) profiles[name] = profile;
        const firstName = imported[0][0];
        const key = historyKey(firstName, state.mode);
        setState({ ...state, users: [...state.users, ...imported.map(([name]) => name)], profiles, profile: firstName, memories: profiles[firstName].memories, history: state.histories[key] || [] });
        setProfileFormOpen(false);
        setProfileName(""); setEducation(""); setInterests(""); setHobbies(""); setImportedMemories([]);
      } else {
        const profile = profileFromJson(root);
        if (!profile) throw new Error("Could not read a profile from this JSON file.");
        const identity = recordValue(root.identity) || {};
        const preferredName = identity.preferred_name || identity.full_name || root.name;
        if (typeof preferredName === "string") setProfileName(preferredName.slice(0, 80));
        setEducation(profile.education);
        setInterests(profile.interests.join(", "));
        setHobbies(profile.hobbies.join(", "));
        setImportedMemories(profile.memories);
      }
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not read this profile JSON.");
    } finally {
      input.value = "";
    }
  }

  async function send(event?: FormEvent) {
    event?.preventDefault();
    const message = draft.trim();
    if (!message || busy || !state) return;
    if (!state.profile) { setError("Create or choose a profile before chatting."); return; }
    const currentProfile = state.profile;
    const currentMode = state.mode;
    const currentHistory = state.history;
    const key = historyKey(currentProfile, currentMode);
    setDraft(""); setBusy(true); setError("");
    try {
      const result = await request<{ reply: string }>("/api/chat", {
        method: "POST",
        body: JSON.stringify({ message, profileName: currentProfile, profile: state.profiles[currentProfile], mode: currentMode, history: currentHistory }),
      });
      const history = [...currentHistory, { role: "user" as const, content: message }, { role: "assistant" as const, content: result.reply }].slice(-20);
      setState((old) => {
        if (!old) return old;
        const histories = { ...old.histories, [key]: history };
        const activeKey = old.profile ? historyKey(old.profile, old.mode) : "";
        return { ...old, histories, history: activeKey === key ? history : old.history };
      });
    } catch (cause) {
      setDraft(message); setError(cause instanceof Error ? cause.message : "Message could not be sent.");
    } finally {
      setBusy(false);
    }
  }

  function clearChat() {
    if (!state?.profile) return;
    const key = historyKey(state.profile, state.mode);
    const histories = { ...state.histories, [key]: [] };
    setState({ ...state, histories, history: [] });
    setError("");
  }

  function addMemory(event: FormEvent) {
    event.preventDefault();
    if (!state?.profile) return;
    const memoryCategory = category.trim();
    const memoryInformation = information.trim();
    if (!memoryCategory || !memoryInformation) { setError("Add both a category and a memory."); return; }
    if (memoryCategory.length > 100 || memoryInformation.length > 2000) { setError("Categories are limited to 100 characters and memories to 2,000."); return; }
    if (state.memories.length >= 100) { setError("This profile has reached the 100-memory limit."); return; }
    const memories = [...state.memories, { category: memoryCategory, information: memoryInformation }];
    const profile = { ...state.profiles[state.profile], memories };
    setState({ ...state, memories, profiles: { ...state.profiles, [state.profile]: profile } });
    setCategory(""); setInformation(""); setError("");
  }

  function removeMemory(index: number) {
    if (!state?.profile) return;
    const memories = state.memories.filter((_, memoryIndex) => memoryIndex !== index);
    const profile = { ...state.profiles[state.profile], memories };
    setState({ ...state, memories, profiles: { ...state.profiles, [state.profile]: profile } });
  }

  function onComposerKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void send(); }
  }

  if (!state) return <main className="loading"><div className="brand-mark">p</div><p>{error || "Waking up your personal space…"}</p><button className="quiet-button" onClick={() => void initialize()}>Try again</button></main>;

  return <main className="shell">
    <aside className="rail">
      <div className="brand-mark">p</div><div className="rail-spacer" />
      <button className={`rail-button ${panelOpen ? "selected" : ""}`} title="Memories" onClick={() => setPanelOpen(!panelOpen)}><span>✳</span></button>
      <div className="avatar">{state.profile?.[0]?.toUpperCase() || "?"}</div>
    </aside>
    <section className="workspace">
      <header className="topbar">
        <div><div className="eyebrow">YOUR PERSONAL SPACE</div><div className="welcome">{state.profile ? `Good to see you, ${state.profile}` : "Welcome to PersonaAI"}</div></div>
        <div className="header-actions">
          <select aria-label="Profile" value={state.profile || ""} disabled={!state.users.length || busy} onChange={(event) => changeProfile(event.target.value)}>
            <option value="" disabled>Choose profile</option>{state.users.map((user) => <option key={user} value={user}>{user}</option>)}
          </select>
          <button className="quiet-button profile-add-button" onClick={() => { setProfileFormOpen(true); setError(""); }}>+ Profile</button>
          <select aria-label="Assistant personality" value={state.mode} disabled={busy} onChange={(event) => changeMode(event.target.value)}>
            {Object.entries(state.personalities).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
          <button className="icon-button" title="Clear conversation" disabled={!state.profile || !state.history.length || busy} onClick={clearChat}>↺</button>
        </div>
      </header>
      {!state.configured && <div className="notice">Set <code>GROQ_API_KEY</code> in your Vercel project environment variables to enable replies.</div>}
      <div className="storage-note">Profiles, memories, and chats are saved in this browser.</div>
      {error && <div className="error-banner" role="alert">{error}<button onClick={() => setError("")} aria-label="Dismiss error">×</button></div>}
      <div className="chat-area">
        {state.history.length === 0 ? <div className="empty-state">
          <div className="sparkle">✳</div><div className="eyebrow">A LITTLE SPACE, JUST FOR YOU</div>
          <h1>{state.profile ? "What’s on your mind?" : "Create your profile"}</h1>
          <p>{state.profile ? "Ask a question, work through an idea, or just say hello." : "Add a profile to start a personalized conversation saved in this browser."}</p>
          {state.profile && <div className="suggestions">
            <button onClick={() => setDraft("Help me plan my day")}>Help me plan my day <span>↗</span></button>
            <button onClick={() => setDraft("Explain something I’ve been curious about")}>Explain something new <span>↗</span></button>
            <button onClick={() => setDraft("What do you remember about me?")}>What do you remember? <span>↗</span></button>
          </div>}
          {!state.profile && <button className="save-button setup-button" onClick={() => setProfileFormOpen(true)}>Create a profile <span>＋</span></button>}
        </div> : <div className="messages">
          {state.history.map((message, index) => <article className={`message ${message.role}`} key={`${index}-${message.role}`}>
            <div className="message-avatar">{message.role === "assistant" ? "p" : state.profile?.[0]?.toUpperCase()}</div>
            <div className="message-content"><div className="message-label">{message.role === "assistant" ? "PERSONAAI" : state.profile}</div>
              {message.role === "assistant" ? <div className="markdown-body"><ReactMarkdown remarkPlugins={[remarkGfm]}>{readableMarkdown(message.content)}</ReactMarkdown></div> : <p>{message.content}</p>}
            </div>
          </article>)}
          {busy && <article className="message assistant"><div className="message-avatar">p</div><div className="message-content"><div className="message-label">PERSONAAI</div><div className="typing"><i /><i /><i /></div></div></article>}
          <div ref={endRef} />
        </div>}
      </div>
      <div className="composer-wrap">
        <form className="composer" onSubmit={send}>
          <textarea value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={onComposerKey} placeholder={state.profile ? "Message PersonaAI…" : "Create a profile to start chatting"} rows={1} maxLength={10000} aria-label="Message" disabled={!state.profile || busy} />
          <div className="composer-footer"><span>Enter to send · Shift + Enter for a new line</span><button className="send-button" type="submit" disabled={!draft.trim() || !state.profile || busy}>↑</button></div>
        </form>
        <div className="disclaimer">PersonaAI can make mistakes. Check important information.</div>
      </div>
    </section>
    {panelOpen && <aside className="memory-panel">
      <div className="panel-heading"><div><div className="eyebrow">PERSONAL CONTEXT</div><h2>Your memories</h2></div><button className="icon-button" onClick={() => setPanelOpen(false)} aria-label="Close memories">×</button></div>
      <p className="panel-intro">Things you’ve saved for PersonaAI to remember about you.</p>
      <form className="memory-form" onSubmit={addMemory}>
        <input value={category} onChange={(event) => setCategory(event.target.value)} placeholder="Category (e.g. Work)" aria-label="Memory category" maxLength={100} disabled={!state.profile} />
        <textarea value={information} onChange={(event) => setInformation(event.target.value)} placeholder="What should I remember?" aria-label="Memory information" rows={3} maxLength={2000} disabled={!state.profile} />
        <button className="save-button" disabled={!state.profile || !category.trim() || !information.trim()}>Save memory <span>＋</span></button>
      </form>
      <div className="memory-list">{!state.profile ? <div className="no-memories">Choose or create a profile first.</div> : state.memories.length === 0 ? <div className="no-memories">No memories yet.<br />Save a detail to help personalize your chats.</div> : state.memories.map((memory, index) => <div className="memory-card" key={`${memory.category}-${index}`}>
        <div className="memory-card-top"><span>{memory.category}</span><button title="Delete memory" onClick={() => removeMemory(index)}>×</button></div><p>{memory.information}</p>
      </div>)}</div>
      <p className="panel-storage-note">Your profiles and memories stay in this browser’s local storage.</p>
    </aside>}
    {profileFormOpen && <div className="profile-modal-backdrop" role="presentation">
      <section className="profile-modal" role="dialog" aria-modal="true" aria-labelledby="profile-form-title">
        <div className="eyebrow">A PERSONAL SPACE FOR EACH PERSON</div><h2 id="profile-form-title">Create a profile</h2>
        <p className="panel-intro">Your profile and conversations are stored locally in this browser.</p>
        <form className="memory-form" onSubmit={createProfile}>
          <label>Profile name<input autoFocus value={profileName} onChange={(event) => setProfileName(event.target.value)} placeholder="Your name" maxLength={80} required /></label>
          <label>Education level<input value={education} onChange={(event) => setEducation(event.target.value)} placeholder="Optional" maxLength={1000} /></label>
          <label>Interests<input value={interests} onChange={(event) => setInterests(event.target.value)} placeholder="Optional, separated by commas" /></label>
          <label>Hobbies<input value={hobbies} onChange={(event) => setHobbies(event.target.value)} placeholder="Optional, separated by commas" /></label>
          <label className="profile-import-label">Import an existing JSON profile (optional)<input type="file" accept=".json,application/json" onChange={(event) => void importProfileFile(event)} /><small>The file is read in this browser. Review the imported fields before saving.</small></label>
          {importedMemories.length > 0 && <div className="import-status">Imported profile context and {importedMemories.length} memory item{importedMemories.length === 1 ? "" : "s"}.</div>}
          {error && <div className="error-banner" role="alert">{error}<button type="button" onClick={() => setError("")} aria-label="Dismiss error">×</button></div>}
          <div className="profile-form-actions"><button type="button" className="quiet-button" disabled={!state.profile} onClick={() => { setProfileFormOpen(false); setProfileName(""); setEducation(""); setInterests(""); setHobbies(""); setImportedMemories([]); setError(""); }}>Cancel</button><button className="save-button" type="submit">Create profile <span>＋</span></button></div>
        </form>
      </section>
    </div>}
  </main>;
}
