import { useState, type ReactNode } from "react";
import { Button, ConfirmModal, FormSection } from "../components";
import { useAsyncOperation } from "../async-operation";
import type { SettingsAction, SettingsRow, SettingsSection } from "../root-types";
import { settingsRowTargetId } from "./settings-search";

function Action({ action, onError }: { action: SettingsAction; onError: (error?: string) => void }) {
  const [confirming, setConfirming] = useState(false);
  const { pending, start, finish, isCurrent } = useAsyncOperation({ abortOnUnmount: false });
  async function run() {
    const token = start();
    if (!token) return;
    onError(undefined);
    try {
      await action.onAction();
      if (isCurrent(token)) setConfirming(false);
    } catch (error) {
      if (isCurrent(token)) {
        setConfirming(false);
        onError(error instanceof Error ? error.message : String(error));
      }
    } finally {
      finish(token);
    }
  }
  return (
    <div className="wapp-settings-action">
      <Button variant={action.variant} tone={action.tone} loading={pending || action.pending} disabled={action.disabled} onClick={() => action.confirmation ? setConfirming(true) : void run()}>
        {action.icon}{action.label}
      </Button>
      {action.disabled && action.disabledReason ? <small>{action.disabledReason}</small> : null}
      {action.confirmation ? <ConfirmModal
        isOpen={confirming}
        onClose={() => { if (!pending) setConfirming(false); }}
        onConfirm={() => void run()}
        loading={pending}
        title={action.confirmation.title}
        message={action.confirmation.message}
        confirmLabel={action.confirmation.confirmLabel ?? action.label}
        variant={action.confirmation.danger ? "danger" : "primary"}
      /> : null}
    </div>
  );
}

export function SettingsFieldRow({ title, description, content, contentPlacement, actions, feedback, danger, labelFor, settingId }: Omit<SettingsRow, "id"> & { settingId?: string }) {
  const [error, setError] = useState<string>();
  const inline = contentPlacement !== "below";
  return (
    <div className={`wapp-settings-field${inline ? " wapp-settings-field-inline" : ""}${danger ? " wapp-settings-field-danger" : ""}`} data-wapp-setting-id={settingId}>
      <div className="wapp-settings-field-label">
        {labelFor ? <label htmlFor={labelFor}>{title}</label> : <strong>{title}</strong>}
        {description ? <p>{description}</p> : null}
      </div>
      {(inline && content) || actions || feedback ? <div className="wapp-settings-field-control">
        {inline ? content : null}
        {feedback ? <div className="wapp-settings-feedback">{feedback}</div> : null}
        {actions ? <div className="wapp-row-actions">
          {Array.isArray(actions) ? actions.map((action: SettingsAction) => <Action key={action.id} action={action} onError={setError} />) : actions}
        </div> : null}
      </div> : null}
      {!inline && content ? <div className="wapp-settings-field-content">{content}</div> : null}
      {error ? <div className="wapp-settings-feedback"><p className="wapp-error" role="alert">{error}</p></div> : null}
    </div>
  );
}

export function SettingsSectionContent({ section }: { section: SettingsSection }) {
  const content: ReactNode = <>
    {section.rows?.map((row) => <SettingsFieldRow key={row.id} settingId={settingsRowTargetId(section.id, row.id)} {...row} />)}
    {section.render?.()}
  </>;
  if (section.collapsible) {
    return (
      <details className="wapp-settings-disclosure" open={section.defaultExpanded || undefined} data-wapp-setting-id={section.id}>
        <summary>{section.title}</summary>
        {section.actions ? <div className="wapp-row-actions">{section.actions}</div> : null}
        <div className="wapp-settings-disclosure-content">{content}</div>
      </details>
    );
  }
  return <FormSection title={section.title} description={section.description} settingId={section.id}>
    {section.actions ? <div className="wapp-row-actions">{section.actions}</div> : null}
    {content}
  </FormSection>;
}
