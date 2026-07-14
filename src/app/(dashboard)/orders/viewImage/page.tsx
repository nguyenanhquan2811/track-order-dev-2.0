// import { auth } from "@/infrastructure/auth";
// import BackButton from "./BackButton";

// export default async function ViewImagePage({
//     searchParams,
// }: {
//     searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
// }) {
//     // check auth
//     const session = await auth();
//     if (!session) throw new Error("UNAUTHENTICATED");

//     const resolvedSearchParams = await searchParams;
//     const filePath = typeof resolvedSearchParams.filePath === "string" ? resolvedSearchParams.filePath : null;

//     if (!filePath) {
//         return (
//             <div style={{ backgroundColor: "#000", height: "100vh", display: "flex", justifyContent: "center", alignItems: "center", color: "white" }}>
//                 <BackButton />
//                 Không tìm thấy ảnh.
//             </div>
//         );
//     }

//     const fileUrl = filePath.startsWith('http') ? filePath : `/api/uploads/${filePath}`;

//     return (
//         <div
//             style={{
//                 position: "fixed",
//                 top: 0,
//                 left: 0,
//                 zIndex: 9999,
//                 width: "100%",
//                 height: "100%",
//                 backgroundColor: "#000",
//                 display: "flex",
//                 flexDirection: "column",
//                 alignItems: "center",
//                 justifyContent: "center",
//             }}
//         >
//             <BackButton />
//             <img
//                 src={fileUrl}
//                 alt="Fullscreen View"
//                 style={{
//                     maxWidth: "100%",
//                     maxHeight: "100vh",
//                     objectFit: "contain",
//                 }}
//             />
//         </div>
//     );
// }
