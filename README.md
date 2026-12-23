# SUPER.MD

A virtual filesystem that attaches computable metadata and execution layers to Markdown files.

super.md Node mounts a directory via FUSE and intercepts file read operations. Content is processed on-demand by executing embedded code blocks.

<img width="400" height="" alt="carbon (3)" src="https://github.com/user-attachments/assets/5d3bd3b9-1258-4458-a133-8835b940ae63" />
<img width="400" height="" alt="carbon (4)" src="https://github.com/user-attachments/assets/36ea6e67-9406-47dd-af8f-e7dd977654b1" />

## Usage
### Prerequisites
- Node.js >= 20
- FUSE

### Install
```bash
npm install -g @ippodake.labs/super-md
```

### Start
```bash
super-md <project_directory>
```
Or without installing:
```bash
npx @ippodake.labs/super-md <project_directory>
```
If it is the first time you open this project, it will ask for the path where you want your virtual files to live

**All files must use the <code>.super.md</code>** extension, standard <code>.md</code> files will behave normally and remain unaffected.

In fact every other file besides <code>.super.md</code> should work perfectly as normal files 

**You can use multiple code blocks in a single file.**


## State Management
- **Edit Mode (1/e):** Standard source text.
- **Exec Mode (2/x):** Process output.

All <code>.super.md</code> files can be edited in **Edit Mode** but read-only in **Exec Mode**

## Execution Blocks

### run-node
````markdown
# Title
```run-node
console.log("## 1 + 1: ", 1 + 1);
```
````
running <code>cat file_name.super.md</code> should return this: 

````markdown
# Title
## 1 + 1: 2
````
### run
````markdown
```run
echo "**hello**"
```
````
running <code>cat file_name.super.md</code> should return this: 

````markdown
**hello**
````

### script
````markdown
```script
./my-script
```
````

### Caching
Append a duration to a block tag. Syntax: `:time` (e.g., `:1h`).
time units supported:
- seconds: s
- minutes: m
- hours: h
- days: d

This block stores its result for 10 minutes. If 10 minutes have passed when reading the file, the code will execute again.

````markdown
```run:10m
echo "cached result"
```
````




