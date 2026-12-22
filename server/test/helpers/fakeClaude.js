// Stands in for the Anthropic client: records each request and answers via `respond(params)`
export function fakeClaude(respond) {
  const calls = [];
  return {
    calls,
    beta: {
      messages: {
        stream(params) {
          calls.push(params);
          return { finalMessage: async () => respond(params, calls.length) };
        },
      },
    },
  };
}

export const ok = (parsed_output) => ({ stop_reason: 'end_turn', parsed_output, content: [] });

// The instruction text is always the last text block of the user message
export function taskText(params) {
  const c = params.messages[0].content;
  return typeof c === 'string' ? c : c[c.length - 1].text;
}
