export const restoreOwner = '00000000-0000-4000-8000-000000000001'
export const restoreOther = '00000000-0000-4000-8000-000000000002'
export function cloudRestoreFixture(owner = restoreOwner) {
  const date = '2026-01-01T00:00:00.000Z'
  const stamp = { created_at: date, updated_at: date }
  return {
    format: 'no-te-cloud', version: 1, ownerId: owner, exportedAt: date,
    data: {
      projects: [{ id: 'p', user_id: owner, name: 'Restored project', description: 'Preserve me', ...stamp }],
      tasks: [
        { id: 't', project_id: 'p', title: 'Todo', description: '', status: 'todo', implementation_notes: 'Keep decisions', ...stamp },
        { id: 'd', project_id: 'p', title: 'Done', description: '', status: 'done', implementation_notes: 'Keep done', ...stamp,
          completed_at: date, archive_grace_started_at: null, archives_at: '2026-01-08T00:00:00.000Z' },
      ],
      // Deliberately child-first: the import must sort the hierarchy.
      folders: [
        { id: 'child', user_id: owner, project_id: 'p', parent_folder_id: 'root', name: 'Child', ...stamp },
        { id: 'root', user_id: owner, project_id: 'p', parent_folder_id: null, name: 'Root', ...stamp },
      ],
      notes: [
        { id: 'n', user_id: owner, project_id: 'p', folder_id: 'child', title: 'Rich note', ...stamp,
          content: { type: 'doc', content: [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '<img> is text', marks: [{ type: 'bold' }] }] }, { type: 'futureExtension', attrs: { keep: true } }] } },
        { id: 'u', user_id: owner, project_id: null, folder_id: null, title: 'Unassigned', content: { type: 'doc', content: [] }, ...stamp },
      ],
      tags: [{ id: 'tag', user_id: owner, name: 'Keep tag', color: '#B994FF', ...stamp }],
      task_notes: [{ task_id: 't', note_id: 'n', created_at: date }, { task_id: 'd', note_id: 'u', created_at: date }],
      task_tags: [{ task_id: 'd', tag_id: 'tag', created_at: date }],
      note_tags: [{ note_id: 'n', tag_id: 'tag', created_at: date }],
    },
  }
}
