// app/manifest.ts
import { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
    return {
        name: 'Track Order',
        short_name: 'Track Order',
        description: 'Theo dõi đơn hàng',
        start_url: '/',

        // ẨN THANH TÌM KIẾM
        display: 'standalone',

        background_color: 'var(--color-surface)',
        theme_color: '#000000',
        icons: [
            {
                src: '/icon-192.png',
                sizes: '192x192',
                type: 'image/png',
            },
            {
                src: '/icon-512.png',
                sizes: '512x512',
                type: 'image/png',
            },
        ],
    }
}
