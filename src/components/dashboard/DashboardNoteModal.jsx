import Modal from '../Modal'
import DocumentationWorkspace from '../documentation/DocumentationWorkspace'
import { useRef } from 'react'
import { resetModalSize } from '../modalResize.js'

export default function DashboardNoteModal({ noteId, notesState, projects, organization, onOpenTask, onClose }) {
  const content = useRef(null)
  async function close() {
    if (!notesState.busy && await notesState.store.flush()) onClose()
  }

  return (
    <Modal movable title="Documentation" className="dashboard-note-dialog" onClose={close}>
      <div ref={content}>
        <DocumentationWorkspace
          singleNote
          initialNoteId={noteId}
          notesState={notesState}
          projects={projects}
          organization={organization}
          onOpenTask={onOpenTask}
          onExit={close}
          onWidthChange={() => resetModalSize(content.current?.closest('dialog'))}
        />
      </div>
    </Modal>
  )
}
