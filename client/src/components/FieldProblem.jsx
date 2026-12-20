// What is wrong with one field, shown under it
export default function FieldProblem({ problems, name }) {
  if (!problems[name]) return null;
  return <small id={`${name}-problem`} className="field-problem" role="alert">{problems[name]}</small>;
}
