/**
 * Reads an application form the way a person would: every visible field with
 * its label, whether it is required, and the choices it offers. Works on
 * labels and ARIA roles instead of site-specific selectors, so the same code
 * covers Greenhouse, Lever, Ashby and Workable.
 */
import type { Frame, Page } from "playwright";

export type FieldKind =
  | "text"
  | "textarea"
  | "select"
  | "combobox"
  | "radio"
  | "checkbox"
  | "checkbox_group"
  | "file";

export interface ScannedField {
  /** Value of the data-jobops-field attribute placed on the element. */
  id: string;
  kind: FieldKind;
  label: string;
  required: boolean;
  /** Choices for select, combobox, radio and checkbox_group. */
  options: string[];
  /** HTML input type for text fields (email, tel, url, number, date...). */
  inputType: string;
  name: string;
}

export type FormScope = Page | Frame;

const FIELD_ATTR = "data-jobops-field";
const OPTION_ATTR = "data-jobops-option";
const MAX_OPTIONS = 300;

/** Runs in the page. Tags fields and returns their description. */
function scanInPage(args: {
  fieldAttr: string;
  optionAttr: string;
  maxOptions: number;
}): ScannedField[] {
  const { fieldAttr, optionAttr, maxOptions } = args;
  const clean = (text: string | null | undefined): string =>
    (text ?? "").replace(/\s+/g, " ").trim();
  const stripMarker = (text: string): string =>
    clean(
      text
        .replace(/\(\s*required\s*\)/gi, "")
        .replace(/\(\s*optional\s*\)/gi, "")
        .replace(/[*✱]/g, ""),
    );
  const isVisible = (el: Element): boolean => {
    const html = el as HTMLElement;
    if (html.getClientRects().length === 0) return false;
    const style = window.getComputedStyle(html);
    return style.visibility !== "hidden" && style.display !== "none";
  };
  const byIds = (ids: string | null): string =>
    clean(
      (ids ?? "")
        .split(/\s+/)
        .map((id) => (id ? document.getElementById(id)?.textContent : ""))
        .join(" "),
    );

  const ownLabel = (el: Element): string => {
    const labelledBy = byIds(el.getAttribute("aria-labelledby"));
    if (labelledBy) return labelledBy;
    const id = el.getAttribute("id");
    if (id) {
      const label = document.querySelector(`label[for="${CSS.escape(id)}"]`);
      if (label && clean(label.textContent)) return clean(label.textContent);
    }
    const wrapping = el.closest("label");
    if (wrapping && clean(wrapping.textContent)) {
      return clean(wrapping.textContent);
    }
    return clean(el.getAttribute("aria-label"));
  };

  /** Question text for a control that has no label of its own. */
  const nearbyLabel = (el: Element, exclude: string[]): string => {
    let node: Element | null = el.parentElement;
    for (let depth = 0; node && depth < 6; depth += 1) {
      if (node.tagName === "FORM" || node.tagName === "BODY") break;
      const group = node.getAttribute("aria-labelledby");
      if (group && byIds(group)) return byIds(group);
      const candidate = node.querySelector(
        "legend, label, [class*='label' i], [class*='question' i], [class*='title' i], h3, h4",
      );
      const text = clean(candidate?.textContent);
      if (text && !exclude.includes(text) && text.length < 600) return text;
      node = node.parentElement;
    }
    return "";
  };

  const isRequired = (el: Element, label: string): boolean => {
    const input = el as HTMLInputElement;
    if (input.required || el.getAttribute("aria-required") === "true") {
      return true;
    }
    if (/[*✱]\s*$|\(\s*required\s*\)/i.test(label)) return true;
    let node: Element | null = el.parentElement;
    for (let depth = 0; node && depth < 4; depth += 1) {
      if (node.tagName === "FORM") break;
      if (
        node.getAttribute("aria-required") === "true" ||
        node.querySelector(
          ":scope > [class*='required' i], :scope > label [class*='required' i], :scope > legend [class*='required' i]",
        )
      ) {
        return true;
      }
      const marker = node.querySelector(":scope > label, :scope > legend");
      if (marker && /[*✱]\s*$/.test(clean(marker.textContent))) return true;
      node = node.parentElement;
    }
    return false;
  };

  const fields: ScannedField[] = [];
  let counter = 0;
  const nextId = () => {
    counter += 1;
    return `f${counter}`;
  };
  for (const stale of Array.from(
    document.querySelectorAll(`[${fieldAttr}], [${optionAttr}]`),
  )) {
    stale.removeAttribute(fieldAttr);
    stale.removeAttribute(optionAttr);
  }

  const choiceGroups = new Map<string, HTMLInputElement[]>();
  const controls = Array.from(
    document.querySelectorAll("input, textarea, select"),
  );

  for (const el of controls) {
    const input = el as HTMLInputElement;
    const tag = el.tagName.toLowerCase();
    const type = (input.getAttribute("type") ?? "text").toLowerCase();
    if (input.disabled) continue;
    if (
      tag === "input" &&
      ["hidden", "submit", "button", "image", "reset", "search"].includes(type)
    ) {
      continue;
    }
    if (el.closest("[aria-hidden='true']") && type !== "file") continue;

    if (tag === "input" && (type === "radio" || type === "checkbox")) {
      const key = `${type}:${input.name || input.id || nextId()}`;
      const group = choiceGroups.get(key) ?? [];
      group.push(input);
      choiceGroups.set(key, group);
      continue;
    }

    if (type === "file") {
      const label = ownLabel(el) || nearbyLabel(el, []);
      const id = nextId();
      el.setAttribute(fieldAttr, id);
      fields.push({
        id,
        kind: "file",
        label: stripMarker(label) || "File upload",
        required: isRequired(el, label),
        options: [],
        inputType: "file",
        name: input.name || input.id || "",
      });
      continue;
    }

    if (!isVisible(el)) continue;
    // Honeypots and inputs without any question are not for people.
    const label = ownLabel(el) || nearbyLabel(el, []);
    const placeholder = clean(input.getAttribute("placeholder"));
    if (!label && !placeholder) continue;

    const id = nextId();
    el.setAttribute(fieldAttr, id);
    const isCombobox =
      tag === "input" &&
      (el.getAttribute("role") === "combobox" ||
        el.getAttribute("aria-autocomplete") === "list");
    const options =
      tag === "select"
        ? Array.from((el as HTMLSelectElement).options)
            .filter((option) => option.value !== "" && !option.disabled)
            .map((option) => clean(option.textContent))
            .filter(Boolean)
            .slice(0, maxOptions)
        : [];
    fields.push({
      id,
      kind:
        tag === "select"
          ? "select"
          : tag === "textarea"
            ? "textarea"
            : isCombobox
              ? "combobox"
              : "text",
      label: stripMarker(label || placeholder),
      required: isRequired(el, label),
      options,
      inputType: tag === "input" ? type : tag,
      name: input.name || input.id || "",
    });
  }

  for (const [key, inputs] of choiceGroups) {
    const usable = inputs.filter(
      (input) => isVisible(input) || ownLabel(input) !== "",
    );
    if (usable.length === 0) continue;
    const type = key.startsWith("radio") ? "radio" : "checkbox";
    const optionLabels = usable.map((input) => stripMarker(ownLabel(input)));
    const id = nextId();

    if (type === "checkbox" && usable.length === 1) {
      const label = optionLabels[0] || nearbyLabel(usable[0], []);
      if (!label) continue;
      usable[0].setAttribute(fieldAttr, id);
      fields.push({
        id,
        kind: "checkbox",
        label: stripMarker(label),
        required: isRequired(usable[0], label),
        options: [],
        inputType: "checkbox",
        name: usable[0].name || usable[0].id || "",
      });
      continue;
    }

    const groupLabel = nearbyLabel(usable[0], optionLabels);
    if (!groupLabel) continue;
    usable[0].setAttribute(fieldAttr, id);
    usable.forEach((input, index) => {
      input.setAttribute(optionAttr, `${id}:${index}`);
    });
    fields.push({
      id,
      kind: type === "radio" ? "radio" : "checkbox_group",
      label: stripMarker(groupLabel),
      required:
        usable.some((input) => isRequired(input, groupLabel)) ||
        /[*✱]\s*$/.test(groupLabel),
      options: optionLabels,
      inputType: type,
      name: usable[0].name || "",
    });
  }

  // Yes/No button pairs (Ashby) behave like radio buttons.
  const seenPairs = new Set<Element>();
  for (const button of Array.from(document.querySelectorAll("button"))) {
    const parent = button.parentElement;
    if (!parent || seenPairs.has(parent) || !isVisible(button)) continue;
    const buttons = Array.from(parent.children).filter(
      (child) => child.tagName === "BUTTON",
    );
    const texts = buttons.map((child) => clean(child.textContent));
    if (
      buttons.length !== 2 ||
      texts
        .map((text) => text.toLowerCase())
        .sort()
        .join("|") !== "no|yes"
    ) {
      continue;
    }
    seenPairs.add(parent);
    const groupLabel = nearbyLabel(parent, texts);
    if (!groupLabel) continue;
    const id = nextId();
    parent.setAttribute(fieldAttr, id);
    buttons.forEach((child, index) => {
      child.setAttribute(optionAttr, `${id}:${index}`);
    });
    fields.push({
      id,
      kind: "radio",
      label: stripMarker(groupLabel),
      required: isRequired(parent, groupLabel),
      options: texts,
      inputType: "button",
      name: "",
    });
  }

  return fields;
}

export function fieldSelector(id: string): string {
  return `[${FIELD_ATTR}="${id}"]`;
}

export function optionSelector(id: string, index: number): string {
  return `[${OPTION_ATTR}="${id}:${index}"]`;
}

/** Opens a custom dropdown to read its choices, then closes it again. */
async function readComboboxOptions(
  scope: FormScope,
  id: string,
): Promise<string[]> {
  const input = scope.locator(fieldSelector(id));
  try {
    await input.click({ timeout: 3000 });
    const options = scope.locator('[role="option"]');
    await options
      .first()
      .waitFor({ state: "visible", timeout: 1500 })
      .catch(() => undefined);
    const texts = (await options.allTextContents())
      .map((text) => text.replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .slice(0, MAX_OPTIONS);
    await input.press("Escape").catch(() => undefined);
    return texts;
  } catch {
    return [];
  }
}

export async function scanForm(scope: FormScope): Promise<ScannedField[]> {
  // tsx/esbuild wraps nested functions in __name(); the page needs a stub.
  await scope.evaluate(
    "globalThis.__name = globalThis.__name || ((value) => value)",
  );
  const fields = await scope.evaluate(scanInPage, {
    fieldAttr: FIELD_ATTR,
    optionAttr: OPTION_ATTR,
    maxOptions: MAX_OPTIONS,
  });
  for (const field of fields) {
    if (field.kind === "combobox") {
      field.options = await readComboboxOptions(scope, field.id);
    }
  }
  return fields;
}
