import type {
  AnchorHTMLAttributes,
  ButtonHTMLAttributes,
  ComponentType,
  ReactNode,
  Ref,
} from "react";
import { cx, sortCx } from "@/utils/cx";
import { directionalIconClass } from "@/utils/directional-icon";

/**
 * R-IDM button (design.md s5/s6/s12): 44px pill (radius 22), padding 0 18,
 * text-ridm-button, 16px icons with a 6px gap, hover fill 6% darker in
 * light / lighter in dark (theme.css hover tokens), pressed scale .98
 * (button-press-motion), disabled 50% opacity, focus 2px accent-text
 * outline at 2px offset (live outline for the on-panel variants).
 *
 * Variants: primary (accent), secondary (control fill, for buttons placed
 * on a surface such as dialogs), secondary-on-ground (surface fill, for
 * buttons placed on the ground), ghost (transparent, muted), live (lime,
 * on a dark panel only), panel (panel-control, white text), danger.
 *
 * Sizes medium/small/xs are kept for API compatibility; all render at the
 * 44px design height so every button is a 44px hit target. Icon-only
 * buttons are 44x44 and need an accessible name (aria-label/labelledby).
 * Icons are component references: leadingIcon={RiAddLine}.
 */

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "secondary-on-ground"
  | "ghost"
  | "live"
  | "panel"
  | "danger";
type ButtonSize = "medium" | "small" | "xs";

type IconComponent = ComponentType<{
  className?: string;
  "aria-hidden"?: boolean | "true" | "false";
}>;

/**
 * What an icon-only button needs in place of visible text. Applied by
 * `Button` / `ButtonLink` when `iconOnly` is the literal `true`.
 */
export type IconOnlyAccessibleName =
  | { "aria-label"?: string; "aria-labelledby": string }
  | { "aria-label": string; "aria-labelledby"?: string };

/** `iconOnly` written as a literal requires an accessible name. */
type WithAccessibleName<P extends { iconOnly?: boolean }> =
  P["iconOnly"] extends true ? IconOnlyAccessibleName : unknown;

export interface ButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  iconOnly?: boolean;
  leadingIcon?: IconComponent;
  trailingIcon?: IconComponent;
  children?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

export interface ButtonLinkProps
  extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "children"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  iconOnly?: boolean;
  leadingIcon?: IconComponent;
  trailingIcon?: IconComponent;
  children?: ReactNode;
  ref?: Ref<HTMLAnchorElement>;
}

const styles = sortCx({
  base: [
    "inline-flex items-center justify-center gap-1.5 whitespace-nowrap overflow-hidden",
    "font-sans select-none cursor-default text-ridm-button",
    "button-press-motion",
    "outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ridm-accent-text",
    "disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50",
  ].join(" "),

  size: {
    medium: "h-11 rounded-[22px] px-[18px] py-0",
    small: "h-11 rounded-[22px] px-[18px] py-0",
    xs: "h-11 rounded-[22px] px-[18px] py-0",
  },

  iconOnlySize: {
    medium: "size-11 p-0 shrink-0",
    small: "size-11 p-0 shrink-0",
    xs: "size-11 p-0 shrink-0",
  },

  icon: {
    medium: "size-4 shrink-0",
    small: "size-4 shrink-0",
    xs: "size-4 shrink-0",
  },

  label: {
    medium: "inline-flex items-center justify-center shrink-0",
    small: "inline-flex items-center justify-center shrink-0",
    xs: "inline-flex items-center justify-center shrink-0",
  },

  variant: {
    primary: "bg-ridm-accent text-ridm-accent-on hover:bg-ridm-accent-hover",
    secondary: "bg-ridm-control text-ridm-text hover:bg-ridm-control-hover",
    "secondary-on-ground":
      "bg-ridm-surface text-ridm-text hover:bg-ridm-surface-hover",
    ghost:
      "bg-transparent text-ridm-muted hover:bg-ridm-ghost-hover hover:text-ridm-text",
    live: "bg-ridm-live text-ridm-live-text hover:bg-ridm-live-hover focus-visible:outline-ridm-live",
    panel:
      "bg-ridm-panel-control text-ridm-panel-text hover:bg-ridm-panel-control-hover focus-visible:outline-ridm-live",
    danger: "bg-ridm-danger text-ridm-panel-text hover:bg-ridm-danger-hover",
  },
});

export function Button<P extends ButtonProps>({
  variant = "primary",
  size = "medium",
  iconOnly = false,
  leadingIcon: Leading,
  trailingIcon: Trailing,
  children,
  className,
  type = "button",
  ref,
  ...props
}: P & WithAccessibleName<P>) {
  return (
    <button
      ref={ref}
      type={type}
      className={cx(
        styles.base,
        styles.size[size],
        styles.variant[variant],
        iconOnly && styles.iconOnlySize[size],
        className,
      )}
      {...props}
    >
      {Leading ? <Leading className={cx(styles.icon[size], directionalIconClass(Leading))} aria-hidden /> : null}
      {!iconOnly && children !== undefined && children !== null && (
        <span className={styles.label[size]}>{children}</span>
      )}
      {!iconOnly && Trailing ? (
        <Trailing className={cx(styles.icon[size], directionalIconClass(Trailing))} aria-hidden />
      ) : null}
    </button>
  );
}

/** Anchor counterpart to Button for navigational actions. */
export function ButtonLink<P extends ButtonLinkProps>({
  variant = "primary",
  size = "medium",
  iconOnly = false,
  leadingIcon: Leading,
  trailingIcon: Trailing,
  children,
  className,
  ref,
  ...props
}: P & WithAccessibleName<P>) {
  return (
    <a
      ref={ref}
      className={cx(
        styles.base,
        styles.size[size],
        styles.variant[variant],
        iconOnly && styles.iconOnlySize[size],
        className,
      )}
      {...props}
    >
      {Leading ? <Leading className={cx(styles.icon[size], directionalIconClass(Leading))} aria-hidden /> : null}
      {!iconOnly && children !== undefined && children !== null && (
        <span className={styles.label[size]}>{children}</span>
      )}
      {!iconOnly && Trailing ? (
        <Trailing className={cx(styles.icon[size], directionalIconClass(Trailing))} aria-hidden />
      ) : null}
    </a>
  );
}

/** Style maps, exported for advanced composition and the dev Design Tuner. */
export const buttonStyles = styles;
