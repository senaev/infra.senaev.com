import type { JSX } from 'react';
import { getObjectEntries } from 'senaev-utils/src/utils/Object/getObjectEntries/getObjectEntries';

const SUBPAGES = {
    Administration: {
        '🟢 Uptime Robot': 'https://stats.uptimerobot.com/mL37XfpFU7',
    },
};

export default function Page (): JSX.Element {
    return <ul>
        {
            getObjectEntries(SUBPAGES).map(([
                chapter,
                pages,
            ], chapterIndex) => <li key={chapterIndex}>
                {chapter}
                <ul>
                    {getObjectEntries(pages).map(([
                        page,
                        address,
                    ], pageIndex) => <li key={pageIndex}>
                        <a
                            target={'_blank'}
                            rel={'noreferrer'}
                            href={address}
                        >
                            {page}
                        </a>
                    </li>)}
                </ul>
            </li>)
        }
    </ul>;
}
