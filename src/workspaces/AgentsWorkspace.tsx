import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import { AgentAvatar } from "../components/agents/AgentAvatar";
import { Button, EmptyState, IconButton } from "../components/ui";
import {
  isFriendlySpecialistColor,
  isReservedAgentColor,
  occupiedAgentColors,
  pickNextAgentColor,
  SPECIALIST_AVATAR_COLORS,
  tintForBotColor,
  type BotAvatarColor,
  type OpenBotBotSummary,
} from "../state/openBotBots";
import { isHubBot } from "../state/botCatalogSync";
import { toolbarShapeFor } from "../state/toolbarPresentation";

type Props = {
  bots: OpenBotBotSummary[];
  mainBotId: string | null;
  busy?: boolean;
  error?: string | null;
  onCreate: (input: {
    name: string;
    role: string;
    description: string;
    avatarColor?: BotAvatarColor;
  }) => Promise<OpenBotBotSummary | null>;
  onUpdate: (input: {
    botId: string;
    name?: string;
    role?: string;
    description?: string;
    avatarColor?: BotAvatarColor;
  }) => Promise<unknown>;
  onDelete: (botId: string) => Promise<void>;
  onOpenChat: (botId: string) => void;
};

export function AgentsWorkspace({
  bots,
  mainBotId,
  busy = false,
  error,
  onCreate,
  onUpdate,
  onDelete,
  onOpenChat,
}: Props) {
  const { hub, specialists } = useMemo(() => {
    const hubBot =
      (mainBotId ? bots.find((b) => b.id === mainBotId) : null) ||
      bots.find((b) => isHubBot(b)) ||
      null;
    const rest = hubBot ? bots.filter((b) => b.id !== hubBot.id) : bots;
    return { hub: hubBot, specialists: rest };
  }, [bots, mainBotId]);

  const ordered = useMemo(
    () => (hub ? [hub, ...specialists] : specialists),
    [hub, specialists],
  );

  const [selectedId, setSelectedId] = useState<string | null>(hub?.id ?? ordered[0]?.id ?? null);
  const selected = ordered.find((b) => b.id === selectedId) || ordered[0] || null;
  const selectedIsHub = selected ? isHubBot(selected) : false;

  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [description, setDescription] = useState("");
  const [avatarColor, setAvatarColor] = useState<BotAvatarColor>("orange");
  const [saving, setSaving] = useState(false);
  const [creating, setCreating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!selected) return;
    setName(selected.name);
    setRole(selected.role);
    setDescription(selected.description || "");
    setAvatarColor(selected.avatarColor);
    setConfirmDelete(false);
    setFormError(null);
  }, [selected?.id, selected?.name, selected?.role, selected?.description, selected?.avatarColor]);

  useEffect(() => {
    if (selectedId && ordered.some((b) => b.id === selectedId)) return;
    setSelectedId(hub?.id ?? ordered[0]?.id ?? null);
  }, [ordered, selectedId, hub?.id]);

  const occupied = occupiedAgentColors(bots, selected?.id);

  async function handleSave(event?: FormEvent) {
    event?.preventDefault();
    if (!selected || saving) return;
    setSaving(true);
    setFormError(null);
    try {
      await onUpdate({
        botId: selected.id,
        name: selectedIsHub ? undefined : name.trim(),
        role: selectedIsHub ? undefined : role.trim(),
        description: description.trim(),
        avatarColor: selectedIsHub ? undefined : avatarColor,
      });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleCreate() {
    if (creating || busy) return;
    setCreating(true);
    setFormError(null);
    try {
      const color = pickNextAgentColor(occupiedAgentColors(bots));
      const bot = await onCreate({
        name: "New agent",
        role: "Specialist",
        description: "",
        avatarColor: color,
      });
      if (bot) setSelectedId(bot.id);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete() {
    if (!selected || selectedIsHub || saving) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const id = selected.id;
      await onDelete(id);
      setConfirmDelete(false);
      setSelectedId(hub?.id ?? null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="agents-workspace no-drag">
      <header className="agents-workspace-header">
        <div>
          <h1 className="home-greeting-title">Agents</h1>
          <p className="sub">
            Cloud-synced teammates. Definitions stay on the hub; chats still run on this desktop.
          </p>
        </div>
        <Button
          type="button"
          variant="primary"
          disabled={creating || busy}
          onClick={() => void handleCreate()}
        >
          <Plus size={16} aria-hidden />
          New agent
        </Button>
      </header>

      {error || formError ? <div className="err">{error || formError}</div> : null}

      {ordered.length === 0 ? (
        <EmptyState
          title="No agents yet"
          description="Create a specialist to sync across your desktops."
          action={
            <Button type="button" variant="primary" onClick={() => void handleCreate()}>
              Create agent
            </Button>
          }
        />
      ) : (
        <div className="agents-workspace-layout">
          <aside className="agents-list" aria-label="Agent list">
            {ordered.map((bot) => {
              const active = selected?.id === bot.id;
              const botIsHub = isHubBot(bot);
              return (
                <button
                  key={bot.id}
                  type="button"
                  className={`agents-list-item${active ? " is-active" : ""}`}
                  onClick={() => setSelectedId(bot.id)}
                >
                  <AgentAvatar
                    shape={toolbarShapeFor(bot)}
                    color={bot.avatarColor}
                    size="sm"
                    label={bot.name}
                  />
                  <span className="agents-list-copy">
                    <span className="agents-list-name">{bot.name}</span>
                    <span className="sub">{botIsHub ? "Hub" : bot.role || "Specialist"}</span>
                  </span>
                </button>
              );
            })}
          </aside>

          {selected ? (
            <form className="agents-editor" onSubmit={(e) => void handleSave(e)}>
              <div className="agents-editor-top">
                <AgentAvatar
                  shape={toolbarShapeFor(selected)}
                  color={selected.avatarColor}
                  size="lg"
                  label={selected.name}
                />
                <div className="agents-editor-actions">
                  <Button type="button" onClick={() => onOpenChat(selected.id)}>
                    Open chat
                  </Button>
                  {!selectedIsHub ? (
                    <IconButton
                      label={confirmDelete ? "Confirm delete" : "Delete agent"}
                      onClick={() => void handleDelete()}
                      disabled={saving || busy}
                    >
                      <Trash2 size={16} aria-hidden />
                    </IconButton>
                  ) : null}
                </div>
              </div>

              {confirmDelete ? (
                <p className="sub agents-delete-hint" role="status">
                  Click delete again to remove this specialist from the cloud catalog and this
                  desktop.
                </p>
              ) : null}

              <label className="agents-field">
                <span>Name</span>
                <input
                  className="input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  disabled={selectedIsHub || saving}
                  maxLength={80}
                  required={!selectedIsHub}
                />
              </label>

              <label className="agents-field">
                <span>Role</span>
                <input
                  className="input"
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  disabled={selectedIsHub || saving}
                  maxLength={120}
                />
              </label>

              <label className="agents-field">
                <span>Instructions</span>
                <textarea
                  className="input agents-instructions"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  disabled={saving}
                  rows={8}
                  maxLength={2000}
                />
              </label>

              {!selectedIsHub ? (
                <fieldset className="agents-field agents-colors">
                  <legend>Avatar color</legend>
                  <div className="agents-color-row">
                    {SPECIALIST_AVATAR_COLORS.map((color) => {
                      const taken = occupied.includes(color) && color !== selected.avatarColor;
                      const disabled =
                        taken || isReservedAgentColor(color) || !isFriendlySpecialistColor(color);
                      return (
                        <button
                          key={color}
                          type="button"
                          className={`agents-color-swatch${
                            avatarColor === color ? " is-selected" : ""
                          }`}
                          style={{ background: tintForBotColor(color) }}
                          aria-label={color}
                          aria-pressed={avatarColor === color}
                          disabled={disabled || saving}
                          onClick={() => setAvatarColor(color)}
                        />
                      );
                    })}
                  </div>
                </fieldset>
              ) : (
                <p className="sub">Hub identity stays Brokee. You can edit instructions only.</p>
              )}

              <div className="agents-editor-footer">
                <Button type="submit" variant="primary" disabled={saving || busy}>
                  {saving ? "Saving…" : "Save changes"}
                </Button>
              </div>
            </form>
          ) : null}
        </div>
      )}
    </div>
  );
}
