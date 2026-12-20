import { useState } from 'react';

function problemOf(input, extra) {
  const { validity } = input;
  const value = input.value.trim();
  if (input.required && !value) return input.tagName === 'SELECT' ? 'Please choose one.' : 'Please fill this in.';
  if (value && validity.typeMismatch && input.type === 'email') return 'This email is not complete, for example name@career141.com.';
  if (value && input.minLength > 0 && value.length < input.minLength) return `At least ${input.minLength} characters.`;
  if (validity.badInput) return 'This is not complete.';
  if (validity.rangeUnderflow) return `The lowest is ${input.min}.`;
  if (validity.rangeOverflow) return `The highest is ${input.max}.`;
  return extra[input.name]?.(value) || '';
}

// Checks every field when the person leaves it, instead of all of them at the end.
// extra: { fieldName: value => 'what is wrong' } for checks the browser cannot do.
export default function useFieldCheck(extra = {}) {
  const [problems, setProblems] = useState({});
  const check = (input) => {
    if (!input.name) return;
    const problem = problemOf(input, extra);
    setProblems(prev => ((prev[input.name] || '') === problem ? prev : { ...prev, [input.name]: problem }));
  };

  return {
    problems,
    formProps: {
      noValidate: true,
      onBlur: (e) => {
        // A message appearing now would move the button the person is about to click
        if (!e.relatedTarget?.closest('button')) check(e.target);
      },
      onInput: (e) => { if (problems[e.target.name]) check(e.target); },
    },
    field: (name) => ({
      name,
      'aria-invalid': Boolean(problems[name]),
      'aria-describedby': problems[name] ? `${name}-problem` : undefined,
    }),
    // For the submit button: true when everything is fine, otherwise goes to the first problem
    checkAll: (form) => {
      const inputs = [...form.elements].filter(el => el.name && 'validity' in el);
      const found = Object.fromEntries(inputs.map(el => [el.name, problemOf(el, extra)]));
      setProblems(found);
      const first = inputs.find(el => found[el.name]);
      first?.focus();
      return !first;
    },
    clear: () => setProblems({}),
  };
}
