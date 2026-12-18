/** Foutmelding onder een formulierveld. */
export function FieldError({ message }: { message?: string }) {
  if (!message) return null
  return (
    <small className="field-error" role="alert">
      {message}
    </small>
  )
}
