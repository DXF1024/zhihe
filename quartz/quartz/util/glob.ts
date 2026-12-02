import path from "path"
import { FilePath } from "./path"
import { globby } from "globby"

export function toPosixPath(fp: string): string {
  return fp.split(path.sep).join("/")
}

export async function glob(
  pattern: string,
  cwd: string,
  ignorePatterns: string[],
): Promise<FilePath[]> {
  const fps = (
    await globby(pattern, {
      cwd,
      ignore: ignorePatterns,
      // 关掉 .gitignore 过滤（Quartz 补丁 #5）。
      // 本仓库把 content/ 和 public/ 写进了 .gitignore（都是构建产物，不入库），
      // 而 globby 默认会读 .gitignore，导致对 content/ 执行时「找到 0 个输入文件」，
      // 构建出一个空站。站点构建不该被版本控制配置影响。
      gitignore: false,
    })
  ).map(toPosixPath)
  return fps as FilePath[]
}
