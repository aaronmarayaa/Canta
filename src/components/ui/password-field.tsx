import { useId, useState, type ComponentProps } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { Button } from './button'

type PasswordFieldProps = Pick<ComponentProps<'input'>, 'name' | 'placeholder' | 'autoComplete' | 'minLength' | 'required' | 'disabled'> & {
  label: 'Password' | 'New password' | 'Confirm password'
}

export function PasswordField({ label, ...inputProps }: PasswordFieldProps) {
  const id = useId()
  const [visible, setVisible] = useState(false)
  const fieldName = label === 'Confirm password' ? 'confirmation password' : label.toLowerCase()
  const action = `${visible ? 'Hide' : 'Show'} ${fieldName}`
  const Icon = visible ? EyeOff : Eye

  return <div className="password-field">
    <label htmlFor={id}>{label}</label>
    <div className="password-entry">
      <input {...inputProps} id={id} type={visible ? 'text' : 'password'} autoCapitalize="none" spellCheck={false} />
      <Button type="button" variant="ghost" size="icon" aria-controls={id} aria-label={action} title={action}
        disabled={inputProps.disabled} onClick={() => setVisible(current => !current)}>
        <Icon aria-hidden="true" />
      </Button>
    </div>
  </div>
}
