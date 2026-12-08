"use client";

import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from "react";
import Image from "next/image";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

type Memory = { category: string; information: string };
type Message = { role: "user" | "assistant"; content: string };
type ProfileData = {
  education: string;
  interests: string[];
  hobbies: string[];
  memories: Memory[];
  context: Memory[];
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
  storageMode: "server" | "browser";
  localDeletedProfiles: string[];
};

const STORAGE_KEY = "persona-ai-browser-data-v1";

class RequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "RequestError";
  }
}

function isStorageUnavailable(cause: unknown): boolean {
  return cause instanceof RequestError && cause.status === 503 && /storage|blob/i.test(cause.message);
}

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
    throw new RequestError(data.detail || "Something went wrong.", response.status);
  }
  return data as T;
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
  const context: Memory[] = [];
  for (const [categoryName, section] of sections) {
    if (section === undefined || context.length >= 100) continue;
    const serialized = JSON.stringify(section);
    if (!serialized) continue;
    const characters = Array.from(serialized);
    for (let offset = 0, part = 1; offset < characters.length && context.length < 100; offset += 1800, part += 1) {
      const suffix = characters.length > 1800 ? ` (${part})` : "";
      context.push({ category: `${categoryName}${suffix}`.slice(0, 100), information: characters.slice(offset, offset + 1800).join("") });
    }
  }
  if (Array.isArray(profile.context)) {
    for (const value of profile.context) {
      const item = recordValue(value);
      if (context.length < 100 && item && typeof item.category === "string" && typeof item.information === "string" && item.category.trim() && item.information.trim()) {
        context.push({ category: item.category.trim().slice(0, 100), information: item.information.trim().slice(0, 1800) });
      }
    }
  }
  const education = typeof profile.education === "string" ? profile.education : identity.education;
  return { education: typeof education === "string" ? education.slice(0, 1000) : "", interests, hobbies, memories: memories.slice(0, 100), context };
}

function storedProfiles(value: unknown): Record<string, ProfileData> {
  const result = Object.create(null) as Record<string, ProfileData>;
  if (!value || typeof value !== "object" || Array.isArray(value)) return result;
  for (const [name, raw] of Object.entries(value)) {
    const profile = profileFromJson(raw);
    if (name.trim() && profile) result[name] = profile;
  }
  return result;
}

function storedProfileMemories(value: unknown): Record<string, Memory[]> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const result = Object.create(null) as Record<string, Memory[]>;
  for (const [name, raw] of Object.entries(value)) {
    if (!name.trim() || !raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const profile = raw as Record<string, unknown>;
    const memories = Array.isArray(profile.memories)
      ? profile.memories.flatMap((item) => {
          const memory = recordValue(item);
          return memory && typeof memory.category === "string" && typeof memory.information === "string"
            ? [{ category: memory.category, information: memory.information }]
            : [];
        })
      : [];
    result[name] = memories.slice(0, 100);
  }
  return result;
}

function memoryKey(memory: Memory) {
  return `${memory.category}\u0000${memory.information}`;
}

function sameMemories(left: Memory[], right: Memory[]) {
  return left.length === right.length && left.every((memory, index) =>
    memory.category === right[index].category && memory.information === right[index].information);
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
  const [profileDialogOpen, setProfileDialogOpen] = useState(false);
  const [profileNameInput, setProfileNameInput] = useState("");
  const [profileEducationInput, setProfileEducationInput] = useState("");
  const [profileInterestsInput, setProfileInterestsInput] = useState("");
  const [profileHobbiesInput, setProfileHobbiesInput] = useState("");
  const [profileToDelete, setProfileToDelete] = useState<string | null>(null);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState("");
  const [busy, setBusy] = useState(false);
  const [savingMemory, setSavingMemory] = useState(false);
  const [preserveLegacyStorage, setPreserveLegacyStorage] = useState(false);
  const [error, setError] = useState("");
  const [panelOpen, setPanelOpen] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  async function initialize() {
    setError("");
    try {
      const remote = await request<{ personalities: Record<string, string>; profiles: Record<string, unknown>; configured: boolean; storageMode: "server" | "browser" }>("/api/state");
      const profiles = Object.create(null) as Record<string, ProfileData>;
      for (const [name, raw] of Object.entries(remote.profiles || {})) {
        const profile = profileFromJson(raw);
        if (name.trim() && profile) profiles[name] = profile;
      }
      let histories: Record<string, Message[]> = {};
      let legacyMemories: Record<string, Memory[]> = {};
      let savedBrowserProfiles: Record<string, ProfileData> = Object.create(null) as Record<string, ProfileData>;
      let savedDeletedProfiles: string[] = [];
      let savedStorageMode: "server" | "browser" = "server";
      let savedProfile: string | null = null;
      let savedMode = "assistant";
      try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved) as Record<string, unknown>;
          if (parsed.storageMode === "browser") {
            savedStorageMode = "browser";
            savedBrowserProfiles = storedProfiles(parsed.profiles);
            savedDeletedProfiles = Array.isArray(parsed.deletedProfiles)
              ? parsed.deletedProfiles.filter((name): name is string => typeof name === "string" && !!name.trim()).slice(0, 100)
              : [];
          } else {
            legacyMemories = storedProfileMemories(parsed.profiles);
          }
          histories = storedHistories(parsed.histories);
          savedProfile = typeof parsed.profile === "string" ? parsed.profile : null;
          savedMode = typeof parsed.mode === "string" && Object.prototype.hasOwnProperty.call(remote.personalities, parsed.mode) ? parsed.mode : "assistant";
        }
      } catch {
        localStorage.removeItem(STORAGE_KEY);
      }

      const storageMode = remote.storageMode === "browser" ? "browser" : "server";
      if (storageMode === "browser" && savedStorageMode === "browser") {
        for (const name of Object.keys(profiles)) delete profiles[name];
        Object.assign(profiles, savedBrowserProfiles);
      }

      let migrationFailed = false;
      let localMigrationFailed = false;
      if (storageMode === "server" && savedStorageMode === "browser") {
        for (const [name, localProfile] of Object.entries(savedBrowserProfiles)) {
          try {
            let profile = profiles[name];
            if (!profile) {
              const created = await request<{ profileName: string; profile: unknown }>("/api/profiles", {
                method: "POST",
                body: JSON.stringify({ name, education: localProfile.education, interests: localProfile.interests, hobbies: localProfile.hobbies }),
              });
              const restoredProfile = profileFromJson(created.profile);
              if (!restoredProfile) throw new Error("Could not restore a saved browser profile.");
              profile = restoredProfile;
              profiles[created.profileName] = profile;
            }
            if (!sameMemories(profile.memories, localProfile.memories)) {
              const savedMemories = await request<{ memories: Memory[] }>("/api/memories", {
                method: "POST",
                body: JSON.stringify({ action: "replace", profileName: name, memories: localProfile.memories }),
              });
              profile.memories = savedMemories.memories;
            }
          } catch {
            localMigrationFailed = true;
            profiles[name] = localProfile;
          }
        }
        for (const name of savedDeletedProfiles) {
          if (!Object.prototype.hasOwnProperty.call(profiles, name)) continue;
          try {
            await request<{ profileName: string }>("/api/profiles", {
              method: "DELETE",
              body: JSON.stringify({ profileName: name }),
            });
            delete profiles[name];
          } catch (cause) {
            if (cause instanceof RequestError && cause.status === 404) delete profiles[name];
            else localMigrationFailed = true;
          }
        }
        if (localMigrationFailed) {
          for (const name of savedDeletedProfiles) delete profiles[name];
        }
      }

      for (const [name, savedMemories] of Object.entries(legacyMemories)) {
        const profile = profiles[name];
        if (!profile) continue;
        const profileContext = new Set(profile.context.map(memoryKey));
        const memories = savedMemories.filter((memory) => !profileContext.has(memoryKey(memory)));
        if (sameMemories(memories, profile.memories)) continue;
        try {
          const result = await request<{ memories: Memory[] }>("/api/memories", {
            method: "POST",
            body: JSON.stringify({ action: "replace", profileName: name, memories }),
          });
          profile.memories = result.memories;
        } catch {
          profile.memories = memories;
          migrationFailed = true;
        }
      }

      setPreserveLegacyStorage(migrationFailed || localMigrationFailed);
      if (migrationFailed) setError("Some earlier browser memories could not be moved into profile storage yet. Try again after checking the storage connection.");
      if (localMigrationFailed) setError("Some profiles are still saved in this browser. Their changes could not all be copied to Vercel storage yet.");
      const selected = savedProfile && Object.prototype.hasOwnProperty.call(profiles, savedProfile)
        ? savedProfile : Object.keys(profiles)[0] || null;
      const key = selected ? historyKey(selected, savedMode) : "";
      setState({
        users: Object.keys(profiles), profiles, profile: selected, mode: savedMode,
        personalities: remote.personalities, memories: selected ? profiles[selected].memories : [],
        histories, history: key ? histories[key] || [] : [], configured: remote.configured,
        storageMode: localMigrationFailed ? "browser" : storageMode,
        localDeletedProfiles: localMigrationFailed || storageMode === "browser" ? savedDeletedProfiles : [],
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not start PersonaAI.");
    }
  }

  useEffect(() => { void initialize(); }, []);
  useEffect(() => {
    if (!state) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        ...(preserveLegacyStorage || state.storageMode === "browser" ? { profiles: state.profiles } : {}),
        ...(state.storageMode === "browser" ? { storageMode: "browser" } : {}),
        ...(state.storageMode === "browser" && state.localDeletedProfiles.length ? { deletedProfiles: state.localDeletedProfiles } : {}),
        profile: state.profile, mode: state.mode, histories: state.histories,
      }));
    } catch {
      setError("Browser storage is unavailable. Your chat history and profile selection may not persist after closing this tab.");
    }
  }, [state, preserveLegacyStorage]);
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

  async function send(event?: FormEvent) {
    event?.preventDefault();
    const message = draft.trim();
    if (!message || busy || !state) return;
    if (!state.profile) { setError("Create a profile to start chatting."); return; }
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

  async function createProfile(event: FormEvent) {
    event.preventDefault();
    if (!state || profileSaving) return;
    const name = profileNameInput.trim().replace(/\s+/g, " ");
    const interests = profileInterestsInput.split(",").map((item) => item.trim()).filter(Boolean);
    const hobbies = profileHobbiesInput.split(",").map((item) => item.trim()).filter(Boolean);
    if (!name || name.length > 80) { setProfileError("Enter a profile name up to 80 characters long."); return; }
    if (["__proto__", "prototype", "constructor"].includes(name.toLowerCase())) { setProfileError("Choose a different profile name."); return; }
    if (profileEducationInput.length > 1000 || [...interests, ...hobbies].some((item) => item.length > 100) || interests.length > 30 || hobbies.length > 30) {
      setProfileError("Education allows 1,000 characters; interests and hobbies allow up to 30 items of 100 characters each.");
      return;
    }
    if (state.users.some((user) => user.toLowerCase() === name.toLowerCase())) {
      setProfileError("A profile with that name already exists.");
      return;
    }

    setProfileSaving(true);
    setProfileError("");
    try {
      let profileName = name;
      let profileData: unknown = {
        education: profileEducationInput.trim(), interests, hobbies, memories: [], context: [],
      };
      let browserFallback = state.storageMode === "browser";
      if (!browserFallback) {
        try {
          const result = await request<{ profileName: string; profile: unknown }>("/api/profiles", {
            method: "POST",
            body: JSON.stringify({ name, education: profileEducationInput.trim(), interests, hobbies }),
          });
          profileName = result.profileName;
          profileData = result.profile;
        } catch (cause) {
          if (!isStorageUnavailable(cause)) throw cause;
          browserFallback = true;
        }
      }
      const profile = profileFromJson(profileData);
      if (!profile) throw new Error("The new profile could not be loaded.");

      setState((old) => {
        if (!old) return old;
        const profiles = { ...old.profiles, [profileName]: profile };
        const users = [...old.users, profileName];
        const key = historyKey(profileName, old.mode);
        return {
          ...old,
          users,
          profiles,
          profile: profileName,
          memories: profile.memories,
          history: old.histories[key] || [],
          storageMode: browserFallback ? "browser" : old.storageMode,
        };
      });
      setProfileNameInput("");
      setProfileEducationInput("");
      setProfileInterestsInput("");
      setProfileHobbiesInput("");
      setProfileDialogOpen(false);
      setError("");
    } catch (cause) {
      setProfileError(cause instanceof Error ? cause.message : "Could not create this profile.");
    } finally {
      setProfileSaving(false);
    }
  }

  async function deleteProfile() {
    if (!state || !profileToDelete || profileSaving) return;
    const profileName = profileToDelete;
    setProfileSaving(true);
    setProfileError("");
    try {
      let browserFallback = state.storageMode === "browser";
      if (!browserFallback) {
        try {
          await request<{ profileName: string }>("/api/profiles", {
            method: "DELETE",
            body: JSON.stringify({ profileName }),
          });
        } catch (cause) {
          if (!isStorageUnavailable(cause)) throw cause;
          browserFallback = true;
        }
      }
      setState((old) => {
        if (!old) return old;
        const profiles = { ...old.profiles };
        delete profiles[profileName];
        const users = old.users.filter((name) => name !== profileName);
        const histories = { ...old.histories };
        const prefix = `${encodeURIComponent(profileName)}:`;
        for (const key of Object.keys(histories)) {
          if (key.startsWith(prefix)) delete histories[key];
        }
        const selectedProfile = old.profile === profileName ? users[0] || null : old.profile;
        const historyKeyForProfile = selectedProfile ? historyKey(selectedProfile, old.mode) : "";
        return {
          ...old,
          users,
          profiles,
          profile: selectedProfile,
          memories: selectedProfile ? profiles[selectedProfile].memories : [],
          histories,
          history: historyKeyForProfile ? histories[historyKeyForProfile] || [] : [],
          storageMode: browserFallback ? "browser" : old.storageMode,
        };
      });
      setProfileToDelete(null);
      setPanelOpen(false);
      setError("");
    } catch (cause) {
      setProfileError(cause instanceof Error ? cause.message : "Could not delete this profile.");
    } finally {
      setProfileSaving(false);
    }
  }

  function updateProfileMemories(profileName: string, memories: Memory[], browserFallback = false) {
    setState((old) => {
      if (!old?.profiles[profileName]) return old;
      const profiles = {
        ...old.profiles,
        [profileName]: { ...old.profiles[profileName], memories },
      };
      return {
        ...old,
        profiles,
        memories: old.profile === profileName ? memories : old.memories,
        storageMode: browserFallback ? "browser" : old.storageMode,
      };
    });
  }

  async function addMemory(event: FormEvent) {
    event.preventDefault();
    if (!state?.profile || savingMemory) return;
    const profileName = state.profile;
    const memoryCategory = category.trim();
    const memoryInformation = information.trim();
    if (!memoryCategory || !memoryInformation) { setError("Add both a category and a memory."); return; }
    if (memoryCategory.length > 100 || memoryInformation.length > 2000) { setError("Categories are limited to 100 characters and memories to 2,000."); return; }
    if (state.memories.length >= 100) { setError("This profile has reached the 100-memory limit."); return; }
    setSavingMemory(true);
    setError("");
    try {
      let memories = [...state.memories, { category: memoryCategory, information: memoryInformation }];
      let browserFallback = state.storageMode === "browser";
      if (!browserFallback) {
        try {
          const result = await request<{ memories: Memory[] }>("/api/memories", {
            method: "POST",
            body: JSON.stringify({ action: "add", profileName, memory: { category: memoryCategory, information: memoryInformation } }),
          });
          memories = result.memories;
        } catch (cause) {
          if (!isStorageUnavailable(cause)) throw cause;
          browserFallback = true;
        }
      }
      updateProfileMemories(profileName, memories, browserFallback);
      setCategory("");
      setInformation("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save this memory.");
    } finally {
      setSavingMemory(false);
    }
  }

  async function removeMemory(index: number) {
    if (!state?.profile || savingMemory) return;
    const profileName = state.profile;
    setSavingMemory(true);
    setError("");
    try {
      let memories = state.memories.filter((_, memoryIndex) => memoryIndex !== index);
      let browserFallback = state.storageMode === "browser";
      if (!browserFallback) {
        try {
          const result = await request<{ memories: Memory[] }>("/api/memories", {
            method: "POST",
            body: JSON.stringify({ action: "delete", profileName, index }),
          });
          memories = result.memories;
        } catch (cause) {
          if (!isStorageUnavailable(cause)) throw cause;
          browserFallback = true;
        }
      }
      updateProfileMemories(profileName, memories, browserFallback);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete this memory.");
    } finally {
      setSavingMemory(false);
    }
  }

  function onComposerKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void send(); }
  }

  if (!state) return <main className="loading"><div className="brand-mark" role="img" aria-label="PersonaAI"><Image src="/futuristic-hare-brain-emblem.png" alt="" width={52} height={52} priority /></div><p>{error || "Waking up your personal space…"}</p><button className="quiet-button" onClick={() => void initialize()}>Try again</button></main>;

  return <main className="shell">
    <aside className="rail">
      <div className="brand-mark" role="img" aria-label="PersonaAI"><Image src="/futuristic-hare-brain-emblem.png" alt="" width={42} height={42} priority /></div><div className="rail-spacer" />
      <button className={`rail-button ${panelOpen ? "selected" : ""}`} title="Memories" onClick={() => setPanelOpen(!panelOpen)}><span>✳</span></button>
      <div className="avatar">{state.profile?.[0]?.toUpperCase() || "?"}</div>
    </aside>
    <section className="workspace">
      <header className="topbar">
        <div><div className="eyebrow">YOUR PERSONAL SPACE</div><div className="welcome">{state.profile ? `Good to see you, ${state.profile}` : "Welcome to PersonaAI"}</div><div className="creator-credit">created by Haris Ali Butt</div></div>
        <div className="header-actions">
          <select aria-label="Profile" value={state.profile || ""} disabled={!state.users.length || busy || savingMemory} onChange={(event) => changeProfile(event.target.value)}>
            <option value="" disabled>{state.users.length ? "Choose profile" : "No profiles available"}</option>{state.users.map((user) => <option key={user} value={user}>{user}</option>)}
          </select>
          <button className="create-profile-button" type="button" title="Create a profile" aria-label="Create a profile" disabled={busy || savingMemory || profileSaving} onClick={() => { setProfileError(""); setProfileDialogOpen(true); }}>+</button>
          <button className="delete-profile-button" type="button" title="Delete the selected profile" aria-label="Delete the selected profile" disabled={!state.profile || busy || savingMemory || profileSaving} onClick={() => { if (state.profile) { setProfileError(""); setProfileToDelete(state.profile); } }}>×</button>
          <select aria-label="Assistant personality" value={state.mode} disabled={busy} onChange={(event) => changeMode(event.target.value)}>
            {Object.entries(state.personalities).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
          <button className="icon-button" title="Clear conversation" disabled={!state.profile || !state.history.length || busy} onClick={clearChat}>↺</button>
        </div>
      </header>
      {!state.configured && <div className="notice">Groq is not configured. For local use, add <code>GROQ_API_KEY</code> to <code>frontend/.env.local</code> and restart the app. For Vercel, add it to the project environment variables.</div>}
      <div className="storage-note">{state.storageMode === "browser" ? "Profiles and memories are saved in this browser. Chat history stays here too." : "Profiles and saved memories are saved persistently. Chat history stays in this browser."}</div>
      {state.storageMode === "browser" && <div className="notice storage-notice" role="status">Vercel storage is not connected. Profile and memory changes are saved on this device only. Connect a private Blob store in Vercel to share them across deployments and devices.</div>}
      {error && <div className="error-banner" role="alert">{error}<button onClick={() => setError("")} aria-label="Dismiss error">×</button></div>}
      <div className="chat-area">
        {state.history.length === 0 ? <div className="empty-state">
          <div className="brain-display" aria-hidden="true">
            <span className="brain-ring brain-ring-one" /><span className="brain-ring brain-ring-two" />
            <svg viewBox="0 0 100 100" role="presentation">
              <path className="brain-outline" d="M50 22c-4-8-14-9-19-2-8-2-15 5-13 13-8 4-9 14-3 20-6 7-4 17 4 21-2 8 4 15 12 14 5 7 15 7 19 0m0-66c4-8 14-9 19-2 8-2 15 5 13 13 8 4 9 14 3 20 6 7 4 17-4 21 2 8-4 15-12 14-5 7-15 7-19 0" />
              <path className="brain-trace" d="M50 22v58M32 34c7 1 10 6 10 12s-4 9-10 9m-5 15c9-1 14-5 14-12m27-24c-7 1-10 6-10 12s4 9 10 9m5 15c-9-1-14-5-14-12M42 46h8m0 15h9m-18 8h9" />
              <circle className="brain-node node-a" cx="32" cy="34" r="2.2" /><circle className="brain-node node-b" cx="27" cy="70" r="2.2" /><circle className="brain-node node-c" cx="68" cy="34" r="2.2" /><circle className="brain-node node-d" cx="73" cy="70" r="2.2" /><circle className="brain-node node-e" cx="50" cy="61" r="2.5" />
            </svg>
          </div><div className="eyebrow">A LITTLE SPACE, JUST FOR YOU</div>
          <h1>{state.profile ? "What’s on your mind?" : "No profiles found"}</h1>
          <p>{state.profile ? "Ask a question, work through an idea, or just say hello." : "Create a profile with + to start chatting."}</p>
          {state.profile && <div className="suggestions">
            <button onClick={() => setDraft("Help me plan my day")}>Help me plan my day <span>↗</span></button>
            <button onClick={() => setDraft("Explain something I’ve been curious about")}>Explain something new <span>↗</span></button>
            <button onClick={() => setDraft("What do you remember about me?")}>What do you remember? <span>↗</span></button>
          </div>}
        </div> : <div className="messages">
          {state.history.map((message, index) => <article className={`message ${message.role}`} key={`${index}-${message.role}`}>
            <div className="message-avatar" role="img" aria-label={message.role === "assistant" ? "PersonaAI" : state.profile || "Profile"}>{message.role === "assistant" ? <Image src="/futuristic-hare-brain-emblem.png" alt="" width={36} height={36} /> : state.profile?.[0]?.toUpperCase()}</div>
            <div className="message-content"><div className="message-label">{message.role === "assistant" ? "PERSONAAI" : state.profile}</div>
              {message.role === "assistant" ? <div className="markdown-body"><ReactMarkdown remarkPlugins={[remarkGfm]}>{readableMarkdown(message.content)}</ReactMarkdown></div> : <p>{message.content}</p>}
            </div>
          </article>)}
          {busy && <article className="message assistant is-responding"><div className="message-avatar" role="img" aria-label="PersonaAI"><Image src="/futuristic-hare-brain-emblem.png" alt="" width={36} height={36} /></div><div className="message-content"><div className="message-label">PERSONAAI</div><div className="typing"><i /><i /><i /></div></div></article>}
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
        <input value={category} onChange={(event) => setCategory(event.target.value)} placeholder="Category (e.g. Work)" aria-label="Memory category" maxLength={100} disabled={!state.profile || savingMemory} />
        <textarea value={information} onChange={(event) => setInformation(event.target.value)} placeholder="What should I remember?" aria-label="Memory information" rows={3} maxLength={2000} disabled={!state.profile || savingMemory} />
        <button className="save-button" disabled={!state.profile || savingMemory || !category.trim() || !information.trim()}>Save memory <span>＋</span></button>
      </form>
      <div className="memory-list">{!state.profile ? <div className="no-memories">Choose a profile first.</div> : state.memories.length === 0 ? <div className="no-memories">No memories yet.<br />Save a detail to help personalize your chats.</div> : state.memories.map((memory, index) => <div className="memory-card" key={`${memory.category}-${index}`}>
        <div className="memory-card-top"><span>{memory.category}</span><button type="button" title="Delete memory" disabled={savingMemory} onClick={() => void removeMemory(index)}>×</button></div><p>{memory.information}</p>
      </div>)}</div>
      <p className="panel-storage-note">Saved memories are attached to this profile and included in its personal context.</p>
    </aside>}
    {profileDialogOpen && <div className="profile-dialog-backdrop" onClick={(event) => { if (event.target === event.currentTarget && !profileSaving) setProfileDialogOpen(false); }}>
      <form className="profile-dialog" role="dialog" aria-modal="true" aria-labelledby="profile-dialog-title" onSubmit={createProfile}>
        <div className="profile-dialog-heading">
          <div><div className="eyebrow">NEW PROFILE</div><h2 id="profile-dialog-title">Create a profile</h2></div>
          <button className="icon-button" type="button" aria-label="Close" disabled={profileSaving} onClick={() => setProfileDialogOpen(false)}>×</button>
        </div>
        <label>Profile name<input autoFocus value={profileNameInput} onChange={(event) => setProfileNameInput(event.target.value)} maxLength={80} required placeholder="Name" disabled={profileSaving} /></label>
        <label>Education (optional)<input value={profileEducationInput} onChange={(event) => setProfileEducationInput(event.target.value)} maxLength={1000} placeholder="Education" disabled={profileSaving} /></label>
        <label>Interests (optional)<input value={profileInterestsInput} onChange={(event) => setProfileInterestsInput(event.target.value)} placeholder="Separate items with commas" disabled={profileSaving} /></label>
        <label>Hobbies (optional)<input value={profileHobbiesInput} onChange={(event) => setProfileHobbiesInput(event.target.value)} placeholder="Separate items with commas" disabled={profileSaving} /></label>
        {profileError && <div className="error-banner profile-dialog-error" role="alert">{profileError}</div>}
        <div className="profile-dialog-actions">
          <button className="profile-dialog-cancel" type="button" disabled={profileSaving} onClick={() => setProfileDialogOpen(false)}>Cancel</button>
          <button className="profile-dialog-submit" type="submit" disabled={profileSaving || !profileNameInput.trim()}>{profileSaving ? "Saving…" : "Create profile"}</button>
        </div>
      </form>
    </div>}
    {profileToDelete && <div className="profile-dialog-backdrop" onClick={(event) => { if (event.target === event.currentTarget && !profileSaving) setProfileToDelete(null); }}>
      <section className="profile-dialog" role="alertdialog" aria-modal="true" aria-labelledby="delete-profile-title">
        <div className="profile-dialog-heading">
          <div><div className="eyebrow">DELETE PROFILE</div><h2 id="delete-profile-title">Delete {profileToDelete}?</h2></div>
          <button className="icon-button" type="button" aria-label="Close" disabled={profileSaving} onClick={() => setProfileToDelete(null)}>×</button>
        </div>
        <p className="delete-profile-message">This also deletes the profile’s saved memories and chat history. This cannot be undone.</p>
        {profileError && <div className="error-banner profile-dialog-error" role="alert">{profileError}</div>}
        <div className="profile-dialog-actions">
          <button className="profile-dialog-cancel" type="button" disabled={profileSaving} onClick={() => setProfileToDelete(null)}>Cancel</button>
          <button className="profile-dialog-delete" type="button" disabled={profileSaving} onClick={() => void deleteProfile()}>{profileSaving ? "Deleting…" : "Delete profile"}</button>
        </div>
      </section>
    </div>}
  </main>;
}
