import { NextRequest, NextResponse } from "next/server";
import { readFile } from "fs/promises";
import path from "path";
import fs from "fs";

export async function GET(
    request: NextRequest,
    { params }: { params: Promise<{ path: string[] }> }
) {
    const resolvedParams = await params;
    const filePathArray = resolvedParams.path;
    
    if (!filePathArray || filePathArray.length === 0) {
        return new NextResponse("File not found", { status: 404 });
    }

    const UPLOAD_DIR = process.env.UPLOAD_DIR || "./uploads";
    const relativePath = filePathArray.join("/");
    const absolutePath = path.join(process.cwd(), UPLOAD_DIR, relativePath);

    // Basic security check to ensure the resolved path is within the UPLOAD_DIR
    const uploadDirPath = path.resolve(process.cwd(), UPLOAD_DIR);
    if (!absolutePath.startsWith(uploadDirPath)) {
        return new NextResponse("Forbidden", { status: 403 });
    }

    try {
        if (!fs.existsSync(absolutePath)) {
            return new NextResponse("File not found", { status: 404 });
        }

        const fileBuffer = await readFile(absolutePath);
        
        // Determine content type based on extension
        const ext = path.extname(absolutePath).toLowerCase();
        let contentType = "application/octet-stream";
        if (ext === ".jpg" || ext === ".jpeg") contentType = "image/jpeg";
        else if (ext === ".png") contentType = "image/png";
        else if (ext === ".webp") contentType = "image/webp";

        return new NextResponse(fileBuffer, {
            headers: {
                "Content-Type": contentType,
                "Cache-Control": "public, max-age=86400",
            },
        });
    } catch (error) {
        console.error("Error reading file:", error);
        return new NextResponse("Internal Server Error", { status: 500 });
    }
}
