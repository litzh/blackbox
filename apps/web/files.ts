export function save(name: string, data: unknown) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
  )
  link.download = name + '.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

export async function read(file: File) {
  if (file.size > 8 * 1024 * 1024) throw Error('文件不能超过 8 MiB')
  return JSON.parse(await file.text()) as unknown
}
