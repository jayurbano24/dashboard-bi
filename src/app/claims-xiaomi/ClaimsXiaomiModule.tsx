'use client';

import React, { useState } from 'react';
import { Card, Title, Text, Tab, TabList, TabGroup, TabPanels, TabPanel } from '@tremor/react';
import ModelsCatalog from './components/ModelsCatalog';
import ClaimsManager from './components/ClaimsManager';
import FallasCatalog from './components/FallasCatalog';
import VerdictsCatalog from './components/VerdictsCatalog';

export default function ClaimsXiaomiModule({ ordersData = [] }: { ordersData?: any[] }) {
  const [selectedIndex, setSelectedIndex] = useState(0);

  return (
    <div className="min-h-screen bg-slate-100 p-3 sm:p-6 max-w-[100vw] overflow-x-hidden">
      <div className="max-w-7xl mx-auto space-y-4 sm:space-y-6 w-full">
        
        {/* Header del Módulo */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <Title className="text-xl sm:text-2xl lg:text-3xl text-orange-600 font-bold">Módulo Claims Xiaomi</Title>
            <Text className="text-slate-600 text-sm sm:text-base">
              Sistema integral de gestión, validación, catálogos y generación de reportes ISP.
            </Text>
          </div>
          <a
            href="/"
            className="text-sm font-medium text-slate-700 hover:text-orange-600 flex items-center justify-center gap-2 bg-white px-4 py-2.5 min-h-[42px] rounded-lg border border-slate-200 shadow-sm w-full sm:w-auto shrink-0"
          >
            ← Volver al Dashboard General
          </a>
        </div>

        {/* Estructura de Pestañas (Tabs) */}
        <Card className="p-0 overflow-hidden shadow-sm bg-white ring-1 ring-slate-200">
          <TabGroup index={selectedIndex} onIndexChange={setSelectedIndex}>
            <div className="border-b border-slate-200 bg-slate-50 px-2 sm:px-4 pt-3 sm:pt-4 dashboard-tab-scroll">
              <TabList className="flex gap-2 sm:gap-4 min-w-min">
                <Tab className="text-xs sm:text-sm font-semibold pb-2 text-slate-600">Gestión de Claims</Tab>
                <Tab className="text-xs sm:text-sm font-semibold pb-2 text-slate-600">Modelos</Tab>
                <Tab className="text-xs sm:text-sm font-semibold pb-2 text-slate-600">Veredictos (Reglas)</Tab>
                <Tab className="text-xs sm:text-sm font-semibold pb-2 text-slate-600">Fallas (Nivel 3)</Tab>
              </TabList>
            </div>

            <div className="p-2 sm:p-4 bg-white min-h-[600px]">
              <TabPanels>
                {/* 1. Gestión de Claims */}
                <TabPanel>
                  <ClaimsManager ordersData={ordersData} />
                </TabPanel>

                {/* 2. Catálogo de Modelos */}
                <TabPanel>
                  <ModelsCatalog />
                </TabPanel>

                {/* 3. Catálogo de Veredictos */}
                <TabPanel>
                  <VerdictsCatalog />
                </TabPanel>

                {/* 4. Catálogo de Fallas */}
                <TabPanel>
                  <FallasCatalog />
                </TabPanel>
              </TabPanels>
            </div>
          </TabGroup>
        </Card>
        
      </div>
    </div>
  );
}
