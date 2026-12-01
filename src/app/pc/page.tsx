import { redirect } from 'next/navigation';

export const metadata = {
  title: 'PC | Dashboard BI',
  description: 'Módulo retirado',
};

export default function PcPage() {
  redirect('/');
}