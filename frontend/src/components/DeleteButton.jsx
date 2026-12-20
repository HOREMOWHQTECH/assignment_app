import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import Icon from './Icon.jsx'
import { errorMessage } from '../api/client.js'

/** Confirmed, animated delete control shared by every delete action. */
export default function DeleteButton({
  itemName = 'this item',
  onDelete,
  onError,
  className = 'btn ghost sm',
  disabled = false,
}) {
  const [pending, setPending] = useState(false)
  const [animationKey, setAnimationKey] = useState(0)
  const [isOpen, setIsOpen] = useState(false)
  const [error, setError] = useState('')
  const pendingRef = useRef(false)
  const triggerRef = useRef(null)
  const cancelRef = useRef(null)
  const dialogRef = useRef(null)
  const id = useId()
  pendingRef.current = pending

  useEffect(() => {
    if (!isOpen) return undefined

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    cancelRef.current?.focus()

    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !pendingRef.current) {
        event.preventDefault()
        setIsOpen(false)
        return
      }

      if (event.key !== 'Tab') return
      const buttons = dialogRef.current?.querySelectorAll('button:not(:disabled)')
      if (!buttons?.length) return
      const first = buttons[0]
      const last = buttons[buttons.length - 1]

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousOverflow
      triggerRef.current?.focus()
    }
  }, [isOpen])

  const openDialog = () => {
    if (pending || disabled) return
    setAnimationKey((key) => key + 1)
    setError('')
    setIsOpen(true)
  }

  const confirmDelete = async () => {
    if (pending || disabled) return
    setPending(true)
    setError('')
    try {
      await onDelete()
      setIsOpen(false)
    } catch (error) {
      const message = errorMessage(error)
      setError(message)
      onError?.(error)
    } finally {
      setPending(false)
    }
  }

  return (
    <>
      <motion.button
        ref={triggerRef}
        className={`${className} delete-button`}
        type="button"
        onClick={openDialog}
        disabled={disabled || pending}
        aria-label={`Delete ${itemName}`}
        title={`Delete ${itemName}`}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        whileHover={{ scale: 1.05 }}
        whileTap={{ scale: 0.84, rotate: -8 }}
        transition={{ type: 'spring', stiffness: 420, damping: 18 }}
      >
        <motion.span
          key={animationKey}
          className="delete-button-icon"
          initial={animationKey ? { scale: 0.82, rotate: -12 } : false}
          animate={animationKey ? { scale: [0.82, 1.22, 0.94, 1], rotate: [-12, 12, -5, 0] } : undefined}
          transition={{ duration: 0.38, ease: 'easeOut' }}
        >
          <Icon name="trash" />
        </motion.span>
      </motion.button>

      {createPortal(<AnimatePresence>
        {isOpen && (
          <motion.div
            className="delete-confirm-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onMouseDown={(event) => {
              if (event.target === event.currentTarget && !pending) setIsOpen(false)
            }}
          >
            <motion.section
              ref={dialogRef}
              className="delete-confirm-dialog"
              role="alertdialog"
              aria-modal="true"
              aria-labelledby={`${id}-title`}
              aria-describedby={`${id}-description`}
              initial={{ opacity: 0, y: 12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.97 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
            >
              <div className="delete-confirm-heading">
                <span className="delete-confirm-badge" aria-hidden="true">
                  <Icon name="trash" />
                </span>
                <div>
                  <h2 id={`${id}-title`}>Delete this item?</h2>
                  <p id={`${id}-description`}>
                    Are you sure you want to delete {itemName}? This action cannot be undone.
                  </p>
                </div>
              </div>
              {error && <p className="delete-confirm-error" role="alert">{error}</p>}
              <div className="delete-confirm-actions">
                <button
                  ref={cancelRef}
                  className="btn out"
                  type="button"
                  onClick={() => setIsOpen(false)}
                  disabled={pending}
                >
                  Cancel
                </button>
                <button
                  className="btn delete-confirm-submit"
                  type="button"
                  onClick={confirmDelete}
                  disabled={pending || disabled}
                >
                  {pending ? 'Deleting…' : 'Delete'}
                </button>
              </div>
            </motion.section>
          </motion.div>
        )}
      </AnimatePresence>, document.body)}
    </>
  )
}
