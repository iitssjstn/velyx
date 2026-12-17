import { useState, type FormEvent } from "react";
import { Pencil, Plus } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { validPin } from "../lib/profiles";
import type { Profile, ProfileList, User } from "../lib/types";
import { Button } from "./Button";
import { ConfirmModal, Modal } from "./Modal";
import { ProfileAvatar } from "./ProfileAvatar";
import { toast } from "./Toast";
import { useT } from "../i18n";

/** Account → Profiles: who watches on this account, managed from the main profile. */
export function ProfileSettings() {
  const { t } = useT();
  const list = useQuery({
    queryKey: ["profiles"],
    queryFn: () => api.get<ProfileList>("/api/profiles"),
  });
  const [editing, setEditing] = useState<Profile | "new" | null>(null);
  const data = list.data;
  if (!data) return null;
  const main = data.profiles.find((p) => p.main);
  const full = data.profiles.length >= data.max;
  const needPin = data.profiles.filter((p) => data.needPin?.includes(p.id));
  return (
    <section className="panel p-5 sm:p-6">
      <h2 className="font-display text-lg font-semibold">
        {t("profiles.tab")}
      </h2>
      <p className="mt-1 text-sm text-muted">
        {t("profiles.intro", { max: data.max })}
      </p>
      {!data.canManage && (
        <p className="mt-4 rounded-lg bg-raised px-3 py-2 text-sm text-muted">
          {t("profiles.onlyMain", { name: main?.name ?? "" })}
        </p>
      )}
      {needPin.length > 0 && (
        <p
          role="status"
          className="mt-4 rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-sm"
        >
          {t("profiles.needPin", {
            names: needPin.map((p) => p.name).join(", "),
          })}
        </p>
      )}
      <ul className="mt-5 divide-y divide-line/60">
        {data.profiles.map((p) => (
          <li key={p.id} className="flex items-center gap-3 py-3">
            <ProfileAvatar profile={p} size={40} showLock />
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{p.name}</p>
              <p className="text-xs text-faint">
                {[
                  p.main ? t("profiles.main") : null,
                  p.maxAge !== null
                    ? t("profiles.kids", { age: p.maxAge })
                    : null,
                  p.hasPin ? t("profiles.locked") : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
            {data.canManage && (
              <Button
                variant="ghost"
                size="sm"
                icon={<Pencil className="size-4" />}
                onClick={() => setEditing(p)}
                aria-label={t("profiles.edit", { name: p.name })}
              />
            )}
          </li>
        ))}
      </ul>
      {data.canManage && (
        <div className="mt-4">
          {full ? (
            <p className="text-sm text-faint">
              {t("profiles.full", { max: data.max })}
            </p>
          ) : (
            <Button
              variant="secondary"
              icon={<Plus className="size-4" />}
              onClick={() => setEditing("new")}
            >
              {t("profiles.add")}
            </Button>
          )}
        </div>
      )}
      <Modal
        title={
          editing === "new"
            ? t("profiles.add")
            : editing
              ? t("profiles.edit", { name: editing.name })
              : ""
        }
        open={editing !== null}
        onClose={() => setEditing(null)}
      >
        {editing !== null && (
          <ProfileForm
            profile={editing === "new" ? null : editing}
            colors={data.colors}
            ages={data.ages}
            onDone={() => setEditing(null)}
          />
        )}
      </Modal>
    </section>
  );
}

function ProfileForm({
  profile,
  colors,
  ages,
  onDone,
}: {
  profile: Profile | null;
  colors: string[];
  ages: number[];
  onDone: () => void;
}) {
  const { t } = useT();
  const qc = useQueryClient();
  const { user, setUser } = useAuth();
  const [name, setName] = useState(profile?.name ?? "");
  const [color, setColor] = useState(profile?.color ?? colors[0] ?? "violet");
  const [maxAge, setMaxAge] = useState<number | null>(profile?.maxAge ?? null);
  const [pin, setPin] = useState("");
  const [removePin, setRemovePin] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const refresh = (changed?: Profile) => {
    void qc.invalidateQueries({ queryKey: ["profiles"] });
    // The name and colour of the one watching now show in the menu too.
    if (changed && user?.profile?.id === changed.id)
      setUser({
        ...user,
        displayName: changed.name,
        profile: { ...changed, count: user.profile.count },
      } as User);
  };
  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = { name: name.trim(), color };
      if (!profile?.main) body.maxAge = maxAge;
      if (pin) body.pin = pin;
      else if (removePin) body.pin = null;
      return profile
        ? api.patch<Profile>(`/api/profiles/${profile.id}`, body)
        : api.post<Profile>("/api/profiles", body);
    },
    onSuccess: (p) => {
      refresh(p);
      if (!profile && user?.profile)
        setUser({
          ...user,
          profile: { ...user.profile, count: (user.profile.count ?? 1) + 1 },
        });
      toast.success(profile ? t("profiles.saved") : t("profiles.added"));
      onDone();
    },
    onError: (err) => toast.error(err),
  });
  const remove = useMutation({
    mutationFn: () => api.del(`/api/profiles/${profile!.id}`),
    onSuccess: () => {
      refresh();
      if (user?.profile)
        setUser({
          ...user,
          profile: {
            ...user.profile,
            count: Math.max(1, (user.profile.count ?? 2) - 1),
          },
        });
      toast.success(t("profiles.removed"));
      onDone();
    },
    onError: (err) => toast.error(err),
  });
  const pinOk = pin === "" || validPin(pin);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim() && pinOk) save.mutate();
  };
  return (
    <form onSubmit={submit} className="space-y-5">
      <label className="block">
        <span className="label">{t("profiles.name")}</span>
        <input
          className="input mt-1"
          value={name}
          maxLength={30}
          required
          autoFocus
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <fieldset>
        <legend className="label">{t("profiles.color")}</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {colors.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setColor(c)}
              aria-pressed={color === c}
              aria-label={t(`profiles.colors.${c}` as "profiles.colors.violet")}
              className={`rounded-full p-0.5 ${color === c ? "ring-2 ring-ink" : ""}`}
            >
              <ProfileAvatar
                profile={{
                  name: name || "?",
                  color: c,
                  avatarUrl: null,
                  hasPin: false,
                }}
                size={32}
              />
            </button>
          ))}
        </div>
      </fieldset>
      {!profile?.main && (
        <div>
          <label className="block">
            <span className="label">{t("profiles.ageLimit")}</span>
            <select
              className="input mt-1"
              value={maxAge ?? ""}
              onChange={(e) =>
                setMaxAge(e.target.value === "" ? null : Number(e.target.value))
              }
            >
              <option value="">{t("profiles.ageNone")}</option>
              {ages.map((a) => (
                <option key={a} value={a}>
                  {t("profiles.ageUpTo", { age: a })}
                </option>
              ))}
            </select>
          </label>
          <p className="mt-1 text-xs text-faint">{t("profiles.ageHint")}</p>
        </div>
      )}
      <div>
        <span className="label">{t("profiles.pin")}</span>
        <p className="mt-1 text-xs text-faint">
          {profile?.hasPin && !removePin
            ? t("profiles.pinSet")
            : t("profiles.pinNone")}
        </p>
        <input
          className="input mt-2 w-40 tracking-[0.4em]"
          inputMode="numeric"
          autoComplete="new-password"
          maxLength={4}
          placeholder="••••"
          aria-label={t("profiles.pinNew")}
          aria-invalid={!pinOk}
          value={pin}
          onChange={(e) =>
            setPin(e.target.value.replace(/\D/g, "").slice(0, 4))
          }
        />
        {!pinOk && (
          <p className="mt-1 text-xs text-danger">{t("profiles.pinInvalid")}</p>
        )}
        {profile?.hasPin && !removePin && (
          <Button
            variant="ghost"
            size="sm"
            className="mt-2"
            onClick={() => {
              setRemovePin(true);
              setPin("");
            }}
          >
            {t("profiles.pinRemove")}
          </Button>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        {profile && !profile.main ? (
          <Button variant="danger" onClick={() => setConfirming(true)}>
            {t("profiles.remove")}
          </Button>
        ) : (
          <span />
        )}
        <Button
          type="submit"
          loading={save.isPending}
          disabled={!name.trim() || !pinOk}
        >
          {t("profiles.save")}
        </Button>
      </div>
      <ConfirmModal
        open={confirming}
        title={t("profiles.remove")}
        confirmLabel={t("profiles.remove")}
        danger
        loading={remove.isPending}
        onClose={() => setConfirming(false)}
        onConfirm={() => remove.mutate()}
      >
        {profile && t("profiles.removeConfirm", { name: profile.name })}
      </ConfirmModal>
    </form>
  );
}
