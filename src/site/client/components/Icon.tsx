import { ICONS, type IconName } from "../../icons.js";

/** Um ícone do Lucide (o mesmo conjunto do servidor e do mapa). */
export function Icon({ name, className = "" }: { name: IconName | string; className?: string }) {
  return (
    <svg
      className={"i " + className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: (ICONS as Record<string, string>)[name] ?? "" }}
    />
  );
}
