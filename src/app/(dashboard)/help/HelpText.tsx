/** Small editorial format: **emphasis** only. React escapes all other text;
 * no HTML, links or executable markup is interpreted here. */
export function HelpText({ text }: { text: string }) {
  return <>{text.split(/(\*\*[^*]+\*\*)/g).map((part, index) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4
      ? <strong key={index}>{part.slice(2, -2)}</strong>
      : part,
  )}</>;
}
