import { type ComponentProps, type ReactNode, useId, useLayoutEffect, useRef } from "react";

import { addStyles, cx } from "./internal.ts";
import css from "./ui.css?inline";

export { useLocale } from "./internal.ts";

// The UI kit Gentic Apps import as `gentic/ui`. Agents write against it from memory, so components
// take the props their HTML element takes. Its CSS sits in the `gentic` layer: any style an app
// writes wins over it. Controls are native elements, which bring keyboard and screen reader support.
addStyles(css);

/** Steps of a quarter rem. */
type Gap = number;
const gapStyle = (gap: Gap) => ({ gap: `${gap / 4}rem` });

/** The app's outer frame: a centered column with a title and actions beside it. */
export function Page({
  title,
  actions,
  className,
  children,
  ...props
}: Omit<ComponentProps<"main">, "title"> & {
  title?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <main className={cx("gentic-page", className)} {...props}>
      {title === undefined && actions === undefined ? null : (
        <header className="gentic-page-header">
          {title === undefined ? null : <h1 className="gentic-heading">{title}</h1>}
          {actions === undefined ? null : <div className="gentic-row">{actions}</div>}
        </header>
      )}
      {children}
    </main>
  );
}

export function Stack({
  gap = 3,
  className,
  style,
  ...props
}: ComponentProps<"div"> & { gap?: Gap }) {
  return (
    <div
      className={cx("gentic-stack", className)}
      style={{ ...gapStyle(gap), ...style }}
      {...props}
    />
  );
}

/** Side by side, wrapping when the app is narrow. */
export function Row({
  gap = 2,
  className,
  style,
  ...props
}: ComponentProps<"div"> & { gap?: Gap }) {
  return (
    <div
      className={cx("gentic-row", className)}
      style={{ ...gapStyle(gap), ...style }}
      {...props}
    />
  );
}

/** As many equal columns as fit, each at least `min` wide. */
export function Grid({
  gap = 4,
  min = "12rem",
  className,
  style,
  ...props
}: ComponentProps<"div"> & { gap?: Gap; min?: string }) {
  return (
    <div
      className={cx("gentic-grid", className)}
      style={{
        ...gapStyle(gap),
        gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${min}), 1fr))`,
        ...style,
      }}
      {...props}
    />
  );
}

export function Card({ className, ...props }: ComponentProps<"div">) {
  return <div className={cx("gentic-card", className)} {...props} />;
}

export function Heading({
  level = 2,
  className,
  ...props
}: ComponentProps<"h2"> & { level?: 1 | 2 | 3 | 4 }) {
  const Tag = `h${level}` as const;
  return <Tag className={cx("gentic-heading", className)} {...props} />;
}

export function Text({
  as: Tag = "p",
  size = "md",
  tone = "default",
  className,
  ...props
}: ComponentProps<"p"> & {
  as?: "p" | "span" | "div";
  size?: "sm" | "md" | "lg" | "xl";
  tone?: "default" | "muted" | "success" | "warning" | "danger";
}) {
  // The three elements take the same props; only their ref types differ.
  const Element = Tag as "p";
  return (
    <Element
      className={cx("gentic-text", className)}
      data-size={size}
      data-tone={tone}
      {...props}
    />
  );
}

/** Give a button that shows only an icon an `aria-label`. */
export function Button({
  variant = "primary",
  size = "md",
  className,
  ...props
}: ComponentProps<"button"> & {
  variant?: "primary" | "secondary" | "outline" | "ghost" | "danger";
  size?: "sm" | "md" | "icon";
}) {
  return (
    <button
      type="button"
      className={cx("gentic-button", className)}
      data-variant={variant}
      data-size={size}
      {...props}
    />
  );
}

interface FieldProps {
  /** Shown above the control and read as its name. Without one, pass an `aria-label`. */
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
}

function useField({ label, hint, error }: FieldProps, givenId: string | undefined) {
  const generated = useId();
  const id = givenId ?? generated;
  // `error={touched && "Required"}` is false or empty until there is one.
  const note = error || hint;
  const noteId = note ? `${id}-note` : undefined;
  return {
    control: {
      id,
      "aria-describedby": noteId,
      "aria-invalid": error ? (true as const) : undefined,
    },
    wrap: (control: ReactNode) => (
      <div className="gentic-field">
        {label === undefined ? null : <label htmlFor={id}>{label}</label>}
        {control}
        {noteId === undefined ? null : (
          <p
            id={noteId}
            className="gentic-text"
            data-size="sm"
            data-tone={error ? "danger" : "muted"}
          >
            {note}
          </p>
        )}
      </div>
    ),
  };
}

export function Input({
  label,
  hint,
  error,
  id,
  className,
  ...props
}: ComponentProps<"input"> & FieldProps) {
  const field = useField({ label, hint, error }, id);
  return field.wrap(
    <input className={cx("gentic-control", className)} {...field.control} {...props} />,
  );
}

/** Its value is a day as `YYYY-MM-DD`; the browser shows it the way the user writes dates. */
export function DateInput(props: Omit<ComponentProps<typeof Input>, "type">) {
  return <Input {...props} type="date" />;
}

export function Textarea({
  label,
  hint,
  error,
  id,
  className,
  ...props
}: ComponentProps<"textarea"> & FieldProps) {
  const field = useField({ label, hint, error }, id);
  return field.wrap(
    <textarea rows={3} className={cx("gentic-control", className)} {...field.control} {...props} />,
  );
}

/** Takes `options`, or `<option>` children. */
export function Select({
  label,
  hint,
  error,
  id,
  options,
  className,
  children,
  ...props
}: ComponentProps<"select"> &
  FieldProps & {
    options?: ReadonlyArray<string | { readonly value: string; readonly label: string }>;
  }) {
  const field = useField({ label, hint, error }, id);
  return field.wrap(
    <span className="gentic-select">
      <select className={cx("gentic-control", className)} {...field.control} {...props}>
        {options?.map((option) => {
          const { value, label: text } =
            typeof option === "string" ? { value: option, label: option } : option;
          return (
            <option key={value} value={value}>
              {text}
            </option>
          );
        })}
        {children}
      </select>
    </span>,
  );
}

export function Checkbox({
  label,
  className,
  children,
  ...props
}: ComponentProps<"input"> & { label?: ReactNode }) {
  return (
    <label className="gentic-checkbox">
      <input type="checkbox" className={className} {...props} />
      {label === undefined && children === undefined ? null : (
        <span>
          {label}
          {children}
        </span>
      )}
    </label>
  );
}

/** Closes on Escape, the close button and a click outside; each calls `onClose`. */
export function Dialog({
  open,
  onClose,
  title,
  actions,
  closeLabel = "Close",
  className,
  children,
  ...props
}: Omit<ComponentProps<"dialog">, "title" | "onClose"> & {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  /** Buttons at the bottom. */
  actions?: ReactNode;
  /** Names the close button, in the app's language. */
  closeLabel?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // Closing on cleanup, before the element is gone, also returns focus when the app unmounts it.
  // oxlint-disable-next-line gentic/no-unreasoned-state-sync -- the browser opens a modal dialog only through a method call
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!open || dialog === null) return;
    dialog.showModal();
    return () => dialog.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={cx("gentic-dialog", className)}
      onCancel={(event) => {
        // A file input inside it also sends `cancel`, when its picker is dismissed.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        onClose();
      }}
      // A browser may close it without asking, as Chrome does on a second Escape.
      onClose={() => {
        if (open) onClose();
      }}
      onPointerDown={(event) => {
        // The backdrop and the dialog's own scrollbar both report the dialog.
        if (event.target !== event.currentTarget) return;
        const box = event.currentTarget.getBoundingClientRect();
        const inside =
          event.clientX >= box.left &&
          event.clientX <= box.right &&
          event.clientY >= box.top &&
          event.clientY <= box.bottom;
        if (!inside) onClose();
      }}
      {...props}
    >
      {open ? (
        <div className="gentic-dialog-body">
          <h2 id={titleId} className="gentic-heading">
            {title}
          </h2>
          {children}
          {actions === undefined ? null : <div className="gentic-dialog-actions">{actions}</div>}
          {/* Last, so opening the dialog focuses the first field and not this. */}
          <Button
            className="gentic-dialog-close"
            variant="ghost"
            size="icon"
            aria-label={closeLabel}
            onClick={onClose}
          >
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
              <path
                d="m4 4 8 8m0-8-8 8"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
          </Button>
        </div>
      ) : null}
    </dialog>
  );
}

export function List({ className, ...props }: ComponentProps<"ul">) {
  // Safari drops list semantics from a list without markers unless the role is explicit.
  return <ul role="list" className={cx("gentic-list", className)} {...props} />;
}

/** A row in a `List`. `actions` sit at its end. */
export function ListItem({
  actions,
  className,
  children,
  ...props
}: ComponentProps<"li"> & { actions?: ReactNode }) {
  return (
    <li className={cx("gentic-list-item", className)} {...props}>
      <div className="gentic-list-item-main">{children}</div>
      {actions === undefined ? null : <div className="gentic-list-item-actions">{actions}</div>}
    </li>
  );
}

export function Progress({
  label,
  value,
  max = 100,
  valueText,
  tone = "default",
  className,
  ...props
}: Omit<ComponentProps<"div">, "children"> & {
  label: ReactNode;
  value: number;
  max?: number;
  /** Shown beside the label, such as `1,200 of 2,000 kcal`. */
  valueText?: string;
  tone?: "default" | "success" | "warning" | "danger";
}) {
  const labelId = useId();
  const share = max > 0 && Number.isFinite(value) ? Math.min(1, Math.max(0, value / max)) : 0;
  return (
    <div className={cx("gentic-progress", className)} {...props}>
      <div className="gentic-progress-label">
        <span id={labelId}>{label}</span>
        {valueText === undefined ? null : <span aria-hidden="true">{valueText}</span>}
      </div>
      <div
        className="gentic-progress-track"
        role="progressbar"
        aria-labelledby={labelId}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(share * 100)}
        aria-valuetext={valueText}
        data-tone={tone}
      >
        <div style={{ width: `${share * 100}%` }} />
      </div>
    </div>
  );
}

/** What to show in place of a list that has nothing in it yet. */
export function Empty({
  icon,
  title,
  action,
  className,
  children,
  ...props
}: Omit<ComponentProps<"div">, "title"> & {
  icon?: ReactNode;
  title: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className={cx("gentic-empty", className)} {...props}>
      {icon === undefined ? null : (
        <div className="gentic-empty-icon" aria-hidden="true">
          {icon}
        </div>
      )}
      <p className="gentic-empty-title">{title}</p>
      {children === undefined ? null : (
        <div className="gentic-text" data-tone="muted">
          {children}
        </div>
      )}
      {action}
    </div>
  );
}
