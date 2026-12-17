export interface Question {
  title: string;
  text: string;
  action: string; // what the button that goes ahead says
  danger?: boolean;
}

/** Shows a question in the middle of the screen. True if the person goes ahead. */
export function ask(question: Question): Promise<boolean> {
  return new Promise((answer) => {
    window.dispatchEvent(new CustomEvent('ask', { detail: { question, answer } }));
  });
}
