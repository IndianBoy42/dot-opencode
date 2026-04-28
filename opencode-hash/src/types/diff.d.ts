declare module "diff" {
  export function diffArrays<T>(oldArray: T[], newArray: T[]): Array<{
    added?: boolean
    removed?: boolean
    count: number
    value: T[]
  }>
}
