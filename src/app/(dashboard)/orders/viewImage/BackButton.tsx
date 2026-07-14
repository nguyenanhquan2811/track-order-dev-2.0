// "use client";

// import { useRouter } from "next/navigation";
// import { ArrowLeft } from "lucide-react";

// export default function BackButton() {
//     const router = useRouter();

//     return (
//         <button
//             onClick={() => router.back()}
//             style={{
//                 position: "absolute",
//                 top: "1.5rem",
//                 left: "1.5rem",
//                 zIndex: 10000,
//                 padding: "0.5rem 1rem",
//                 background: "rgba(255, 255, 255, 0.1)",
//                 color: "white",
//                 border: "1px solid rgba(255, 255, 255, 0.2)",
//                 borderRadius: "0.5rem",
//                 cursor: "pointer",
//                 display: "flex",
//                 alignItems: "center",
//                 gap: "0.5rem",
//                 backdropFilter: "blur(4px)",
//                 fontSize: "1rem",
//             }}
//         >
//             <ArrowLeft size={20} />
//             Quay lại
//         </button>
//     );
// }
